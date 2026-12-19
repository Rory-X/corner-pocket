import * as T from 'three';
import type { Clip } from '../game/journal.ts';

// Only 16 base quaternions are needed to carry painted numbers from stroke to
// stroke. A re-rack starts a new orientation chain. No keyframes in storage.
export function startingRotation(id: number) {
  return new T.Quaternion().setFromEuler(
    new T.Euler(-0.55 - (id % 3) * 0.112, ((id % 5) - 2) * 0.297, ((id % 7) - 3) * 0.36),
  );
}
export function rotations(clips: readonly Clip[], until: number) {
  const q = Array.from({ length: 16 }, (_, id) => startingRotation(id));
  const delta = new T.Quaternion();
  if (clips[until]?.breaking || clips[until]?.mark) return q;
  let start = until;
  while (start > 0 && !clips[start - 1].mark) {
    start--;
    if (clips[start].breaking) break;
  }
  for (let n = start; n < until; n++) {
    const { turns } = clips[n];
    if (!turns) continue;
    for (let j = 0; j < turns.length; j += 5) {
      const id = turns[j];
      delta.set(turns[j + 2], turns[j + 4], -turns[j + 3], turns[j + 1]);
      q[id].premultiply(delta).normalize();
    }
  }
  return q;
}
