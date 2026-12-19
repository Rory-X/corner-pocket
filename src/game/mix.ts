import type { MusicScene } from './jukebox.ts';

const key = 'corner-pocket.mixer.v1';
export type Bus = 'room' | 'effects' | 'voice';
const defaults = { room: 28, effects: 90, voice: 67 };
const duck = { room: 1, sighting: 0.49, impact: 0.16, rolling: 0.4 };
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
export type Play = (name: string, level: number, pan: number, rate: number) => void;

/** Music has its own saved player. Keep the atmosphere and on-table foley on
 * separate buses; disabling one never rewinds or re-enables the other. */
export class HouseMix {
  readonly levels = { ...defaults };
  private store?: StoragePort;
  private buses?: Record<Bus, GainNode>;
  private scene: MusicScene = 'room';
  private nextGlass = 12.8;
  private glass = 0;
  private feet = [0, 0];
  private step = [0, 2];
  constructor(store?: StoragePort) {
    this.store = store;
    try {
      const value = JSON.parse(store?.getItem(key) ?? 'null');
      for (const bus of ['room', 'effects', 'voice'] as const)
        if (Number.isInteger(value?.[bus]) && value[bus] >= 0 && value[bus] <= 100)
          this.levels[bus] = value[bus];
    } catch {
      /* Keep the local defaults if storage is blocked or corrupt. */
    }
  }
  bind(a: AudioContext, master: GainNode) {
    if (this.buses) return this.buses;
    this.buses = { room: a.createGain(), effects: a.createGain(), voice: a.createGain() };
    for (const bus of Object.values(this.buses)) {
      bus.gain.value = 0;
      bus.connect(master);
    }
    this.mix('room', 0.26);
    this.mix('effects', 0.012);
    this.mix('voice', 0.012);
    return this.buses;
  }
  setVolume(bus: Bus, value: number) {
    if (!Number.isFinite(value)) return;
    this.levels[bus] = Math.round(Math.max(0, Math.min(100, value)));
    this.mix(bus, 0.018);
    try {
      this.store?.setItem(key, JSON.stringify(this.levels));
    } catch {
      /* session only */
    }
  }
  setScene(scene: MusicScene) {
    if (scene === this.scene) return;
    this.scene = scene;
    this.mix('room', scene === 'impact' ? 0.019 : scene === 'room' ? 0.44 : 0.1);
  }
  private mix(bus: Bus, seconds: number) {
    const node = this.buses?.[bus];
    if (!node) return;
    const gain =
      bus === 'room'
        ? (this.levels.room / 100) * duck[this.scene]
        : bus === 'voice'
          ? this.levels.voice / 100
          : this.levels.effects / defaults.effects;
    node.gain.setTargetAtTime(gain, node.context.currentTime, seconds);
  }
  stop() {
    this.feet.fill(0);
  }
  // Driven by actual movement, not pressed keys (walking into a rail is silent).
  // Both sets of shoes use the animation's half-stride. No catch-up on refocus.
  tick(dt: number, player: boolean, mark: boolean, play: Play) {
    if (!this.levels.room || this.scene !== 'room') {
      this.stop();
      return;
    }
    const delta = Math.min(dt, 0.25);
    for (let i = 0; i < 2; i++) {
      if (!(i ? mark : player)) {
        this.feet[i] = 0;
        continue;
      }
      this.feet[i] -= delta;
      if (this.feet[i] <= 0) {
        const n = this.step[i]++ % 4;
        play(
          'step' + (n + 1),
          i ? 0.292 : 0.405,
          (i ? 0.21 : -0.22) + (n % 2 ? 0.055 : -0.055),
          i ? 0.921 : 1.02,
        );
        this.feet[i] += Math.PI / 8.35;
      }
    }
    this.nextGlass -= delta;
    if (this.nextGlass <= 0 && !mark && !player) {
      this.nextGlass = [17.3, 12.7, 24.2, 18.9, 15.2][this.glass % 5];
      play('glass' + (1 + (this.glass % 2)), 0.129, -0.48, 0.91 + 0.06 * Math.sin(this.glass++));
    }
  }
}

// The source is a real ball rolling between impacts. Limit pitch variation to
// avoid turning a break's combined motion into a single implausibly fast ball.
export function rollingMix(speed: number, pan = 0) {
  const v = Math.max(0, speed);
  return {
    level: Math.min(0.089, 0.043 * Math.sqrt(v)),
    rate: 0.65 + 0.59 * Math.min(1, Math.sqrt(v / 3.4)),
    pan: Math.max(-0.78, Math.min(0.78, pan)),
  };
}

// HTML media fallback for desktop engines without Web Audio. Keep short voices
// bounded; a stalled download must not sound seconds after its collision.
export class MediaClips {
  private voices = new Set<{ stop: () => void }>();
  play(url: string, volume: number, rate: number) {
    if (!volume || this.voices.size >= 6) return;
    const el = new Audio();
    const stop = () => {
      if (!this.voices.delete(voice)) return;
      clearTimeout(limit);
      el.onended = el.onerror = null;
      el.pause();
    };
    const voice = { stop };
    const limit = setTimeout(stop, 350);
    el.onended = el.onerror = stop;
    this.voices.add(voice);
    try {
      el.volume = Math.min(1, volume);
      el.playbackRate = rate;
      el.src = url;
      void el.play().then(() => clearTimeout(limit), stop);
      return voice;
    } catch {
      stop();
    }
  }
  stop() {
    for (const voice of this.voices) voice.stop();
  }
}
