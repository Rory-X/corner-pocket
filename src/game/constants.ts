import { table } from './contract.ts';
import type { Ball, Layout, Pocket } from './types.ts';

export const R = table.radius;
export const H = 0.79;
export const OB_POCKETS: readonly Pocket[] = ['HL', 'ML', 'FL', 'HR', 'MR', 'FR'];
export const POCKET_NAMES: Record<Pocket, string> = {
  HL: '近左底袋',
  HR: '近右底袋',
  ML: '左中袋',
  MR: '右中袋',
  FL: '远左底袋',
  FR: '远右底袋',
};
export const LAYOUT_NAMES = { drill: '自由练习', straight: '三球直线', break: '开球练习' };
export const color = [
  '#fff9ec',
  '#f6b719',
  '#1452b1',
  '#db241c',
  '#663395',
  '#f4701e',
  '#007554',
  '#8e161b',
  '#101219',
];
export const sampleHz = 120;
export const previewPower = 0.52;
export const maxTip = 0.5;
export const start = { x: 0, y: -1.76 };
// The straight drill is a fixed line through a known point on the far-right mouth.
// Only the initial position is arranged. After walking, the player's feet determine yaw.
const spot = { x: -0.32, y: -0.68 };
const line = Math.atan2(0.635 - spot.x, 1.27 - spot.y);
export const straightStart = { x: spot.x + (start.y - spot.y) * Math.tan(line), y: start.y };

// These are deliberately reproducible setups, not targets for an aim magnet.
export function layout(name: Layout, rack: Ball[]): Ball[] {
  if (name === 'break') return rack.map((b) => ({ ...b }));
  if (name === 'straight')
    return [
      { id: 0, ...spot },
      { id: 3, x: spot.x + 0.41 * Math.sin(line), y: spot.y + 0.41 * Math.cos(line) },
      { id: 8, x: -0.29, y: 0.54 },
    ];
  const course = [
    { id: 0, x: 0, y: -0.68 },
    { id: 3, x: 0.0266, y: 0.092 },
    { id: 8, x: -0.29, y: 0.54 },
  ];

  return course.concat([
    { id: 13, x: -0.417, y: -0.993 },
    { id: 10, x: 0.41, y: -0.87 },
    { id: 1, x: -0.372, y: -0.37 },
    { id: 14, x: 0.205, y: -0.295 },
    { id: 6, x: -0.532, y: 0.023 },
    { id: 11, x: 0.437, y: 0.3 },
    { id: 4, x: -0.125, y: 0.85 },
    { id: 2, x: 0.545, y: 0.915 },
    { id: 9, x: -0.48, y: 1.025 },
    { id: 12, x: 0.277, y: 1.09 },
    { id: 7, x: -0.235, y: 0.25 },
    { id: 5, x: 0.095, y: 0.59 },
    { id: 15, x: -0.127, y: -1.1 },
  ]);
}

export function respot(balls: Ball[], id: number): Ball[] {
  const rest = balls.filter((b) => b.id !== id);
  const ideal = id === 8 ? 0.635 : -0.68;
  for (let i = 0; i < 68; i++) {
    const y = ideal + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (2 * R + 0.001);
    if (Math.abs(y) < 1.23 && rest.every((b) => Math.hypot(b.x, b.y - y) > 2 * R)) {
      return [{ id, x: 0, y }, ...rest].sort((a, b) => a.id - b.id);
    }
  }
  throw new Error('无法复位，请重新摆球');
}
