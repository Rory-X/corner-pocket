import type { Ball } from './types.ts';

// Keep the kernel's tight spatial ordering (including its contact gaps). Only
// move the numbers, with a private stream independent of either player's shots.
// Version 2 journals use this exact draw order; a rerack repeats the same deal.
export function clubRack(template: readonly Ball[], seed: number): Ball[] {
  if (template.length !== 16 || template[0].id !== 0 || template[5].id !== 8)
    throw Error('八球球阵模板不完整');
  let state = seed >>> 0;
  function draw(count: number) {
    state = (state + 0x9e3779b9) >>> 0;
    let v = state;
    v = Math.imul(v ^ (v >>> 16), 0x21f0aaad);
    v = Math.imul(v ^ (v >>> 15), 0x735a2d97);
    return Math.floor((((v ^ (v >>> 15)) >>> 0) / 4294967296) * count);
  }
  const solid = 1 + draw(7),
    stripe = 9 + draw(7);
  const [left, right] = draw(2) ? [solid, stripe] : [stripe, solid];
  const bag = Array.from({ length: 15 }, (_, i) => i + 1).filter(
    (n) => n !== 8 && n !== left && n !== right,
  );
  return template.map(({ x, y }, i) => {
    let id;
    if (i === 0) id = 0;
    else if (i === 5) id = 8;
    else if (i === 11) id = left;
    else if (i === 15) id = right;
    else [id] = bag.splice(draw(bag.length), 1);
    return { id, x, y };
  });
}
