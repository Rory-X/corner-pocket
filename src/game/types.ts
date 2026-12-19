import type { LagResult } from './lag.ts';
import type { Plan, Turn } from './duel.ts';
import type { Aim, Evidence, Pocket } from './contract.ts';

// Table coordinates are in metres, +y points away from the head of the table.
export type Point = { x: number; y: number };
export type Ball = Point & { id: number };
// legacyRim is added only when reconstructing a shot predating pocket clearance.
export type Shot = Aim & { power: number; legacyRim?: true };
export type Layout = 'drill' | 'straight' | 'break';
export type Geometry = {
  width: number;
  length: number;
  linear: { p1: Point; p2: Point; height: number }[];
  circular: { center: Point; radius: number; height: number }[];
  pockets: { center: Point; radius: number }[];
};
export type Preview = {
  elevation: number;
  path: Point[];
  first: number[];
  outgoing: { start: Point; dir: Point; stub: number } | null;
};
export type Fact = Evidence & { t: number; strength: number; x: number };
export type Playback = {
  lag?: LagResult;
  guide: Preview;
  ids: number[];
  events: Fact[];
  duration: number;
  elevation: number;
  crossedHead: boolean;
  frames: Float32Array; // xyz, wxyz for each id; last frame exactly at rest
  final: Ball[];
};
export type Setup = { geometry: Geometry; rack: Ball[]; version: string };
export type Commands = {
  setup: { input: null; output: Setup };
  lag: { input: { shot: Shot; mark: Shot }; output: Playback };
  npc: { input: Turn; output: Plan };
  preview: { input: { balls: Ball[]; shot: Shot }; output: Preview };
  play: { input: { balls: Ball[]; shot: Shot }; output: Playback };
};
export type Request = {
  [K in keyof Commands]: { id: number; task: K; data: Commands[K]['input'] };
}[keyof Commands];
export type Reply =
  | { id: number; result: Commands[keyof Commands]['output'] }
  | { id: number; error: string }
  | { id: number; fault: string };
export type { Aim, Pocket };
