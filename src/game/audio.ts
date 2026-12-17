import type { Line } from './remarks.ts';
import { HouseMix, MediaClips, rollingMix, type Bus } from './mix.ts';
import type { MusicScene } from './jukebox.ts';
import { createRadio } from './radio.ts';
import type { Fact } from './types.ts';

// These WAV one-shots are edited recordings, not synth patches. Load the bytes early,
// including when the offline build supplies a data: URL. Do not unlock audio until input.
const takes = import.meta.glob<string>(
  ['../sounds/*.wav', '../foley/*.wav', '../foley/*.mp3', '../voice/*.mp3'],
  {
    eager: true,
    query: '?url',
    import: 'default',
  },
);
const bank = Object.entries(takes).map(([file, url]) => ({
  name: file.split('/').at(-1)!.slice(0, -4),
  url,
  data: !window.AudioContext
    ? null
    : fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(file);
          return r.arrayBuffer();
        })
        .catch(() => null),
}));
export class PoolAudio {
  readonly music = createRadio();
  private context?: AudioContext;
  private master?: GainNode;
  readonly house: HouseMix;
  private focus = true;
  private bed?: { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode };
  private rooms?: Record<Bus, GainNode>;
  private speaking?: { stop(): void };
  private direct?: MediaClips;
  private samples = new Map<string, AudioBuffer>();
  private voices = new Set<AudioBufferSourceNode>();
  private variation = 0;
  private lastHit = -1;
  private power = 0;
  private lastRail = -1;
  private otherRail: number | null = null;
  private onFailure: () => void;
  muted = false;
  constructor(onFailure = () => {}) {
    this.onFailure = onFailure;
    let storage: Storage | undefined;
    try {
      storage = window.localStorage;
    } catch {
      /* file: / private mode */
    }
    this.house = new HouseMix(storage);
  }
  wake() {
    if (this.muted) return;
    try {
      if (!window.AudioContext) {
        this.direct ??= new MediaClips();
        return this.music.unlockElement();
      }
      if (!this.context) {
        const a = (this.context = new AudioContext({ latencyHint: 'interactive' }));
        const limit = a.createDynamicsCompressor();
        limit.threshold.value = -8;
        limit.knee.value = 6;
        limit.ratio.value = 5;
        limit.attack.value = 0.002;
        limit.release.value = 0.098;
        this.master = a.createGain();
        this.master.gain.value = this.focus ? 0.91 : 0;
        this.master.connect(limit).connect(a.destination);
        this.rooms = this.house.bind(a, this.master);
        void Promise.all(
          bank.map(async ({ name, data }) => {
            const bytes = await data;
            if (!bytes) throw new Error(name);
            const sample = await a.decodeAudioData(bytes);
            if (name !== 'felt' && name !== 'murmur') {
              this.samples.set(name, sample);
              return;
            }
            const source = a.createBufferSource(),
              gain = a.createGain(),
              pan = a.createStereoPanner();
            const felt = name === 'felt';
            source.buffer = sample;
            source.loop = true;
            gain.gain.value = 0;
            source
              .connect(gain)
              .connect(pan)
              .connect(felt ? this.rooms!.effects : this.rooms!.room);
            if (felt) this.bed = { source, gain, pan };
            else {
              pan.pan.value = -0.145;
              gain.gain.setTargetAtTime(0.27, a.currentTime, 0.59);
            }
            source.start();
          }),
        ).catch(() => this.onFailure());
      }
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
      // A missing decoder must not take the short pool sounds down with it.
      if (this.master && this.music.status !== 'failed') {
        try {
          this.music.unlock(this.context, this.master);
        } catch {
          this.music.status = 'failed';
          this.music.onChange();
        }
      }
    } catch {
      this.muted = true;
      this.onFailure();
    }
  }
  toggle() {
    this.muted = !this.muted;
    this.music.setMuted(this.muted);
    if (!this.muted) this.wake();
    if (this.muted) this.stop();
    this.fadeMaster();
  }
  private fadeMaster() {
    if (this.master && this.context)
      this.master.gain.setTargetAtTime(
        !this.focus || this.muted ? 0 : 0.91,
        this.context.currentTime,
        0.012,
      );
  }
  setFocus(focus: boolean) {
    this.focus = focus;
    this.music.setFocus(focus);
    if (!focus) this.stop();
    this.fadeMaster();
  }
  setScene(scene: MusicScene) {
    this.music.setScene(scene);
    this.house.setScene(scene);
  }
  movement(dt: number, player: boolean, mark: boolean) {
    if (!this.context || this.muted || !this.focus) return;
    this.house.tick(dt, player, mark, (name, level, pan, rate) =>
      this.play(name, level, pan, rate, 0, 'room'),
    );
  }
  stop() {
    this.direct?.stop();
    for (const v of this.voices) v.stop();
    this.voices.clear();
    this.speaking = undefined;
    this.house.stop();
    this.rolling(0);
  }
  rolling(speed: number, pan = 0) {
    if (!this.context || !this.bed) return;
    const t = this.context.currentTime;
    const mix = rollingMix(speed, pan);
    this.bed.gain.gain.setTargetAtTime(mix.level, t, 0.048);
    this.bed.source.playbackRate.setTargetAtTime(mix.rate, t, 0.095);
    this.bed.pan.pan.setTargetAtTime(mix.pan, t, 0.124);
  }
  speak(line: Line) {
    this.hush();
    this.speaking = this.play('mark-' + line, 0.84, 0.18, 0.983, 0.045, 'voice');
  }
  hush() {
    this.speaking?.stop();
    this.speaking = undefined;
  }
  private play(name: string, level: number, pan: number, rate: number, delay = 0, bus: Bus = 'effects') {
    if (!this.focus || this.muted) return;
    if (this.direct) {
      const url = bank.find((take) => take.name === name)?.url;
      if (url) return this.direct.play(url, (level * this.house.levels[bus]) / 100, rate);
      return;
    }
    const a = this.context,
      sample = this.samples.get(name);
    if (!a || !sample || !this.rooms || this.voices.size >= (bus === 'room' ? 4 : 18)) return;
    const v = a.createBufferSource();
    v.buffer = sample;
    v.playbackRate.value = rate;
    const gain = a.createGain();
    gain.gain.value = level;
    const stereo = a.createStereoPanner();
    stereo.pan.value = Math.max(-0.84, Math.min(0.84, pan));
    v.connect(gain).connect(stereo).connect(this.rooms[bus]);
    this.voices.add(v);
    v.onended = () => {
      if (this.speaking === v) this.speaking = undefined;
      this.voices.delete(v);
      v.disconnect();
      gain.disconnect();
      stereo.disconnect();
    };
    v.start(a.currentTime + delay);
    return v;
  }
  strike(power: number, pan = 0, otherPower?: number) {
    this.lastHit = this.lastRail = -1;
    this.power = power;
    this.otherRail = otherPower === undefined ? null : -1;
    if (otherPower !== undefined) this.play('cue-mid', 0.12 + 0.54 * Math.sqrt(otherPower), 0.51, 1.027);

    this.play(
      power < 0.27 ? 'cue-low' : power < 0.69 ? 'cue-mid' : 'cue-high',
      0.24 + 0.62 * Math.sqrt(power),
      pan,
      0.96 + 0.07 * power,
    );
  }
  impact(e: Fact, delay = 0, cluster = false) {
    if ((!this.context && !this.direct) || this.muted) return;
    const energy = Math.max(0, Math.min(1, e.strength / 4.7)),
      x = e.x * 0.98;
    if (e.kind === 'down' || e.kind === 'off') {
      this.play('pocket', 0.74, x, 0.966 + Math.random() * 0.054, delay);
      return;
    }
    if (cluster && e.kind === 'hit' && this.power > 0.39) {
      this.lastHit = e.t + 0.07;
      this.play('rack', 0.6 + 0.59 * this.power, x, 0.956 + 0.054 * this.power, delay);
      return;
    }
    const rail = e.kind === 'rail';
    // Deduplicate a physical cluster, not a render frame. A break has many distinct attacks.
    const other = rail && e.ball === 1 && this.otherRail !== null;
    if (e.t - (other ? this.otherRail! : rail ? this.lastRail : this.lastHit) < (rail ? 0.024 : 0.009))
      return;
    if (other) this.otherRail = e.t;
    else if (rail) this.lastRail = e.t;
    else this.lastHit = e.t;
    const alternate = !rail && ++this.variation % 2 === 0 ? '2' : '';
    const name = rail
      ? 'rail'
      : `click-${energy < 0.17 ? 'soft' : energy < 0.54 ? 'mid' : 'hard'}${alternate}`;
    const level = (rail ? 0.56 : 1) * (0.086 + 0.91 * Math.pow(energy, 0.51));
    this.play(
      name,
      level,
      x,
      (rail ? 0.91 : 0.98) + 0.04 * energy + 0.036 * (Math.random() - 0.5),
      delay,
    );
  }
}
