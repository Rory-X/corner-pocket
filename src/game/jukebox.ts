// The music deck uses one streaming media element for the entire session. Unlike
// the short effects, full songs are never expanded into simultaneous PCM buffers.
export type Track = { id: string; title: string; style: string; url: string };
export type MusicScene = 'room' | 'sighting' | 'impact' | 'rolling';
export const duck = { room: 1, sighting: 0.64, impact: 0.29, rolling: 0.74 } as const;
const key = 'corner-pocket.jukebox.v1';
export const defaultLevel = 34;
export class Jukebox {
  readonly tracks: readonly Track[];
  private media: HTMLAudioElement;
  private store?: Pick<Storage, 'getItem' | 'setItem'>;
  private bus?: GainNode;
  private direct = false;
  private nextRequest = 0;
  private pending = false;
  private loaded = -1;
  private focus = true;
  private muted = false;
  private failed = new Set<number>();
  private scene: MusicScene = 'room';
  private index = 0;
  volume = defaultLevel;
  enabled = true;
  status: 'idle' | 'starting' | 'playing' | 'blocked' | 'failed' = 'idle';
  onChange = () => {};

  constructor(
    tracks: readonly Track[],
    media: HTMLAudioElement,
    store?: Pick<Storage, 'getItem' | 'setItem'>,
  ) {
    if (!tracks.length) throw new Error('Empty jukebox');
    this.tracks = tracks;
    this.media = media;
    this.store = store;
    try {
      const saved = JSON.parse(store?.getItem(key) ?? 'null');
      if (typeof saved?.enabled === 'boolean') this.enabled = saved.enabled;
      if (Number.isInteger(saved?.volume) && saved.volume >= 0 && saved.volume <= 100)
        this.volume = saved.volume;
      this.index = Math.max(
        0,
        tracks.findIndex((t) => t.id === saved?.id),
      );
    } catch {
      /* Storage can be disabled on file: and in private browsing. */
    }
    media.preload = 'none';
    media.onended = () => {
      if (media.ended) this.skip(1, false);
    };
    // Some media-only engines stall on inline MP3 without rejecting play().
    // Do not treat a slow HTTP stream or an ordinary buffering event as failure.
    media.onstalled = () => {
      if (this.direct && this.pending && !media.readyState && this.current.url.startsWith('data:')) {
        this.nextRequest++;
        this.pending = false;
        this.loaded = -1;
        media.pause();
        this.status = 'failed';
        this.onChange();
      }
    };
    media.onerror = () => {
      if (media.error && this.loaded === this.index) this.failedTrack();
    };
  }
  get current() {
    return this.tracks[this.index];
  }
  get position() {
    return this.index + 1;
  }
  get wantsAudio() {
    return !this.muted && this.focus && this.enabled && this.volume > 0;
  }
  private save() {
    try {
      this.store?.setItem(
        key,
        JSON.stringify({ id: this.current.id, volume: this.volume, enabled: this.enabled }),
      );
    } catch {
      /* Session only. */
    }
  }
  // Called only from a user gesture. One source binding per element, even on retries.
  unlockElement() {
    if (!this.bus) this.direct = true;
    if (this.status !== 'failed') this.sync();
  }
  unlock(a: AudioContext, master: GainNode) {
    if (this.direct) return this.unlockElement();
    if (!this.bus) {
      const gain = a.createGain();
      gain.gain.value = 0;
      a.createMediaElementSource(this.media).connect(gain).connect(master);
      this.bus = gain;
    }
    if (this.status !== 'failed') this.sync();
  }
  setScene(value: MusicScene) {
    if (value === this.scene) return;
    this.scene = value;
    this.mix(value === 'impact' ? 0.024 : value === 'sighting' ? 0.1 : 0.35);
  }
  private mix(ease: number) {
    const value = this.wantsAudio ? (this.volume / 100) * duck[this.scene] : 0;
    if (this.direct) this.media.volume = value;
    else if (this.bus) this.bus.gain.setTargetAtTime(value, this.bus.context.currentTime, ease);
  }
  setFocus(focused: boolean) {
    if (this.focus !== focused) {
      this.focus = focused;
      this.sync();
    }
  }
  setMuted(value: boolean) {
    this.muted = value;
    this.sync();
  }
  setVolume(value: number) {
    if (!Number.isFinite(value)) return;
    this.volume = Math.max(0, Math.min(100, Math.round(value)));
    if (this.volume > 0) this.enabled = true;
    this.save();
    this.sync();
    this.mix(0.024);
    this.onChange();
  }
  toggle() {
    this.enabled =
      !this.enabled || !this.volume || this.status === 'blocked' || this.status === 'failed';
    if (this.volume === 0) this.volume = defaultLevel;
    this.failed.clear();
    if (this.status === 'failed') this.status = 'idle';
    this.save();
    this.sync();
    this.onChange();
  }
  skip(direction: 1 | -1, manual = true) {
    if (manual) this.failed.clear();
    const n = this.tracks.length;
    for (let i = 0; i < n; i++) {
      this.index = (this.index + direction + n) % n;
      if (!this.failed.has(this.index)) break;
    }
    this.save();
    this.sync();
    this.onChange();
  }
  private failedTrack() {
    if (this.loaded < 0) return;
    this.failed.add(this.loaded);
    this.loaded = -1;
    this.nextRequest++;
    this.pending = false;
    if (this.failed.size < this.tracks.length) {
      this.skip(1, false);
      return;
    }
    this.media.pause();
    this.status = 'failed';
    this.onChange();
  }
  private sync() {
    if (!this.bus && !this.direct) return;
    if (!this.wantsAudio) {
      this.nextRequest++;
      this.pending = false;
      this.media.pause();
      this.mix(0.018);
      this.status = 'idle';
      this.onChange();
      return;
    }
    if (this.failed.has(this.index)) {
      this.status = 'failed';
      this.onChange();
      return;
    }
    if (this.loaded !== this.index) {
      this.nextRequest++;
      this.pending = false;
      this.media.pause();
      this.loaded = this.index;
      this.media.src = this.current.url;
    }
    if (this.pending || (!this.media.paused && !this.media.ended)) return;
    const ticket = ++this.nextRequest;
    if (this.bus) {
      const gain = this.bus.gain,
        at = this.bus.context.currentTime;
      gain.cancelScheduledValues(at);
      gain.setValueAtTime(0, at);
    } else this.mix(0);
    this.pending = true;
    this.status = 'starting';
    this.onChange();
    void this.media
      .play()
      .then(() => {
        if (this.nextRequest !== ticket) return;
        this.pending = false;
        this.status = 'playing';
        this.mix(0.26);
        this.onChange();
      })
      .catch((e: unknown) => {
        if (this.nextRequest !== ticket) return;
        this.pending = false;
        if (e instanceof Error && e.name === 'NotSupportedError') {
          this.failedTrack();
          return;
        }
        this.status = 'blocked';
        this.onChange();
      });
  }
}
