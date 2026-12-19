import type { Aim } from './types.ts';
import { maxTip } from './constants.ts';

export function moveTip(aim: Aim, dx: number, dy: number, fine: boolean): Aim {
  const rate = fine ? 0.001 : 0.004;
  const x = aim.tipRight + dx * rate,
    y = aim.tipUp - dy * rate;
  const scale = Math.min(1, (maxTip - Number.EPSILON) / Math.hypot(x, y));
  return { ...aim, tipRight: x * scale, tipUp: y * scale };
}

// Name the point on the ball, not the predicted outcome. A low hit does not
// necessarily draw the white back after a long roll or soft strike.
export function tipLabel({ tipRight: x, tipUp: y }: Aim) {
  const vertical = y > 0.025 ? '高杆' : y < -0.025 ? '低杆' : '';
  const english = x > 0.025 ? '右塞' : x < -0.025 ? '左塞' : '';
  if (vertical && english) return vertical + ' · ' + english;
  if (english) return english;
  return vertical || (x || y ? '近中杆' : '中杆');
}

// One nudge per press, independent of key repeat and frame rate. The exact
// mouse path and its 50% radius limit are shared, including Shift+F.
export function nudge(code: string, tip: boolean) {
  switch (code) {
    case 'ArrowLeft':
      return { dx: tip ? -5 : -1, dy: 0 };
    case 'ArrowRight':
      return { dx: tip ? 5 : 1, dy: 0 };
    case 'ArrowUp':
      return tip ? { dx: 0, dy: -5 } : null;
    case 'ArrowDown':
      return tip ? { dx: 0, dy: 5 } : null;
    default:
      return null;
  }
}
