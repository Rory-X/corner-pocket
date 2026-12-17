import {
  group,
  box,
  cyl,
  rod,
  flat,
  fade,
  torus,
  label,
  lettering,
  lathe,
  plane,
  surface,
  unlit,
  type Parent,
} from './primitives.ts';
import type { Finishes } from './table.ts';

// Rear wall. The nameplates follow the actual jukebox rather than advertising
// music which can't be selected. Entirely local geometry, lettering and trim.
export function loungeDetails(room: Parent, f: Finishes) {
  const ruby = surface(0x66231b, 0.37),
    jade = surface(0x074543, 0.22, 0.25),
    honey = unlit(0xf7b75e),
    sea = unlit(0x68dbce);
  const juke = group(room, -1.63, 0, 4.49);
  juke.rotation.y = Math.PI - 0.155;
  box(juke, f.trim, 0, 0.078, 0, 0.948, 0.156, 0.628, 0.052);
  box(juke, ruby, 0, 0.669, 0, 0.903, 1.16, 0.567, 0.062);
  const dome = cyl(juke, ruby, 0, 1.16, 0, 0.448, 0.508, 0.448, 42);
  dome.rotation.x = Math.PI / 2;
  for (const [height, width, mat] of [
    [0.201, 0.952, f.bronze],
    [0.254, 0.934, f.walnut],
    [0.638, 0.876, f.bronze],
    [0.957, 0.946, f.walnut],
  ] as const)
    box(juke, mat, 0, height, 0.013, width, 0.046, 0.6, 0.009);
  box(juke, f.leather, 0, 0.594, 0.301, 0.606, 0.628, 0.039, 0.013);
  for (let i = -6; i < 7; i++)
    for (const sign of [-1, 1]) {
      const x = i * 0.079;
      const lo = Math.max(-0.28, -0.28 - x),
        hi = Math.min(0.28, 0.28 - x);
      if (hi > lo)
        rod(
          juke,
          i % 4 ? f.bronze : honey,
          [x + lo, 0.59 + lo * sign, 0.332],
          [x + hi, 0.59 + hi * sign, 0.332],
          0.0049,
          0.0049,
          6,
        );
    }
  const records = cyl(juke, f.trim, 0, 1.142, 0.294, 0.324, 0.038, 0.324, 36);
  records.rotation.x = Math.PI / 2;
  for (let i = 0; i < 5; i++) {
    const edge = torus(juke, i === 3 ? honey : f.bronze, 0, 1.14, 0.338, 0.06 + i * 0.05, 0.0047);
    edge.rotation.x = 0;
  }
  for (let i = 0; i < 4; i++) {
    const r = 0.333 + 0.028 * i;
    const m = [sea, f.bronze, honey, f.bronze][i];
    for (const k of [-1, 1]) rod(juke, m, [k * r, 0.246, 0.326], [k * r, 1.16, 0.326], 0.011);
    for (let n = 0; n < 24; n++) {
      const a = (n * Math.PI) / 24,
        b = a + Math.PI / 24;
      rod(
        juke,
        m,
        [r * Math.cos(a), 1.16 + r * Math.sin(a), 0.326],
        [r * Math.cos(b), 1.16 + r * Math.sin(b), 0.326],
        0.011,
        0.011,
        8,
      );
    }
  }
  const menu = label(512, 256, (c) => {
    c.fillStyle = '#102024';
    c.fillRect(0, 0, 512, 256);
    c.textAlign = 'center';
    c.fillStyle = '#ecaa54';
    c.font = '62px Yellowtail';
    c.fillText('Corner  Hi-Fi', 256, 60);
    for (const [i, t] of ['George Street Shuffle', 'C-Funk', 'Hep Cats'].entries()) {
      c.fillStyle = '#eedcaa';
      c.fillRect(17, 79 + i * 56, 478, 45);
      c.textAlign = 'left';
      c.fillStyle = '#361c19';
      c.font = '600 34px "Barlow Condensed"';
      c.fillText('0' + (i + 1) + '    ' + t.toUpperCase(), 32, 113 + i * 56);
      c.fillStyle = '#a8411c';
      c.fillRect(460, 89 + i * 56, 23, 25);
    }
  });
  box(juke, f.bronze, 0, 1.05, 0.35, 0.661, 0.371, 0.073, 0.034);
  plane(juke, lettering(menu), 0, 1.051, 0.389, 0.602, 0.307);
  for (let i = 0; i < 12; i++)
    box(juke, i % 3 === 2 ? ruby : f.ivory, -0.264 + 0.048 * i, 0.829, 0.39, 0.038, 0.045, 0.059, 0.006);
  flat(juke, fade(0x080509, 0.92), 0, 0.008, 0, 1.66, 1.24);
  const glow = fade(0xf6893b, 0.37, true);
  plane(juke, glow, 0, 0.835, 0.442, 1.86, 2.95);
  flat(juke, glow, 0, 0.012, 0.545, 1.85, 1.82);
  // Tint the near edge of each table, then catch the light in the lip of the glass.
  const glaze = surface(0x9f6c3b, 0.14, 0.44);
  for (const [x, z, y] of [
    [3.09, -3.22, 0.711],
    [3.12, -1.23, 0.711],
    [3.05, 1.625, 0.711],
    [-3.12, -3.53, 1.07],
    [-3.18, -0.51, 1.07],
  ]) {
    cyl(room, jade, x, y, z, 0.074, 0.004, 0.074, 18);
    lathe(
      room,
      glaze,
      [
        [0.037, 0],
        [0.045, 0.122],
        [0.045, 0.135],
        [0.04, 0.135],
        [0.04, 0.113],
        [0, 0.113],
      ],
      x,
      y + 0.003,
      z,
      16,
    );
    torus(room, f.bronze, x, y + 0.138, z, 0.042, 0.0023);
    for (let i = 0; i < 2; i++)
      box(room, f.ivory, x - 0.012 + 0.023 * i, y + 0.126, z, 0.018, 0.012, 0.017, 0.002).rotation.y =
        i * 0.89;
  }
  const sign = group(room, -4.378, 1.964, 3.122);
  sign.rotation.y = Math.PI / 2;
  box(sign, f.walnut, 0, 0, 0, 1.327, 1.646, 0.09, 0.031);
  const board = label(640, 800, (c) => {
    c.fillStyle = '#112b29';
    c.fillRect(0, 0, 640, 800);
    c.strokeStyle = c.fillStyle = '#eedeba';
    c.lineWidth = 3;
    c.strokeRect(17, 17, 606, 766);
    c.textAlign = 'center';
    c.font = '98px Yellowtail';
    c.fillText('Friday  Eight', 320, 145);
    c.font = '600 34px "Barlow Condensed"';
    c.fillText('O P E N    T A B L E S    •    8    P M', 320, 218);
    c.beginPath();
    c.arc(320, 409, 130, 0, Math.PI * 2);
    c.stroke();
    for (const k of [-1, 1]) {
      c.beginPath();
      c.moveTo(320 - 157 * k, 508);
      c.lineTo(320 + 157 * k, 307);
      c.lineWidth = 8;
      c.stroke();
    }
    c.fillStyle = '#112b29';
    c.beginPath();
    c.arc(320, 409, 79, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = c.strokeStyle = '#f3ad51';
    c.lineWidth = 3;
    c.stroke();
    c.font = '600 123px "Barlow Condensed"';
    c.fillText('8', 320, 451);
    c.font = '600 49px "Barlow Condensed"';
    c.fillText('WINNER BREAKS', 320, 647);
    c.fillStyle = '#eedeba';
    c.font = '600 28px "Barlow Condensed"';
    c.fillText('C O R N E R    P O C K E T      /      E S T.  1 9 8 7', 320, 735);
  });
  plane(sign, lettering(board), 0, 0, 0.048, 1.217, 1.53);
  box(sign, honey, 0, 0.767, 0.093, 0.84, 0.009, 0.045);
}
