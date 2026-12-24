import type { AddPart, Mesh, Vec3 } from '../mesh';

import { alongLine } from '../plates';
import { at, loft, tile, Z } from '../sculpt';
import { box, mirrorX, xdrum, type Side } from '../shapes';
import { foot } from './feet';
import { armour, cover, onSide, panel, pin } from './kit';
import { thigh } from './thigh';

/** Hip, knee and ankle. Both thighs are 19.2 long and both shins 22.8. */
export const JOINTS: Record<Side, readonly [Vec3, Vec3, Vec3]> = {
  1: [
    [13.4, 0, 50],
    [16, 1.5, 31.04],
    [18.8, -7.4, 10.24],
  ],
  [-1]: [
    [-13.4, 0, 50],
    [-15.9, 8.4, 32.92],
    [-18.8, 7.5, 10.32],
  ],
};

/** Kneecap, stacked front strip and flat-sided calf, from ankle to knee. */
function lowerLeg(part: AddPart): void {
  part(
    'knee-plate',
    armour([
      [-2.8, 7.6, 26],
      [2.8, 7.6, 26],
      [-1.9, 7.6, 16.8],
      [1.9, 7.6, 16.8],
      [-5, 3.4, 27],
      [5, 3.4, 27],
      [-5.1, 3, 21],
      [5.1, 3, 21],
      [-3.7, 3.4, 16.8],
      [3.7, 3.4, 16.8],
      [-4.8, 1.8, 26.6],
      [4.8, 1.8, 26.6],
      [-4.8, 1.8, 21],
      [4.8, 1.8, 21],
      [-3.6, 2, 16.8],
      [3.6, 2, 16.8],
    ]),
  );
  part(
    'knee-face',
    panel(
      [0, 7.6, 21.8],
      [0, 1, 0],
      [
        [-2.4, 3.6],
        [2.4, 3.6],
        [1.6, -4],
        [-1.6, -4],
      ],
      0.45,
    ),
  );
  for (const t of [1, -1])
    part(
      'frame-knee-bolt' + (t > 0 ? '-outer' : '-inner'),
      pin([3.95 * t, 5.5, 23.8], [0.88 * t, 0.47, 0], 0.6, 0.2),
    );
  part(
    'shin',
    armour(
      loft([
        [1.6, -3.4, 3.4, -2.6, 4.4, 0.5],
        [18, -3.7, 3.7, -1, 5.2, 0.5],
      ]),
    ),
  );
  for (const [i, [lo, hi, y, w]] of [
    [1.8, 4.6, 5.6, 2.7],
    [4.9, 9.2, 6.1, 2.8],
    [9.5, 11.4, 6.7, 3],
    [11.7, 17.4, 6.3, 2.9],
  ].entries())
    part(
      `shin-plate-${i}`,
      armour(
        loft([
          [lo, -w, w, 3, y - 0.15, 0.45],
          [hi, -w, w, 3, y, 0.45],
        ]),
      ),
    );
  part(
    'calf',
    armour(
      [
        [-3.6, 2, 4],
        [3.8, 2, 4],
        [-5, 3.4, 8.4],
        [5.3, 3.4, 8.4],
        [-5, 3.8, 18.6],
        [5.3, 3.8, 18.6],
        [-4.2, 2.4, 21.6],
        [4.4, 2.4, 21.6],
        [-4, -5.2, 21.6],
        [4.2, -5.2, 21.6],
        [-4.4, -7.4, 18.4],
        [4.6, -7.4, 18.4],
        [-5, -4.4, 18.6],
        [5.3, -4.4, 18.6],
        [-4.4, -6.8, 10],
        [4.6, -6.8, 10],
        [-5, -4.2, 9.4],
        [5.3, -4.2, 9.4],
        [-3.6, -2.8, 4],
        [3.8, -2.8, 4],
      ],
      { cuts: [at([0, -4.6, 14], [0, 1, 0.03])] },
    ),
  );
  for (const t of [1, -1] as const) {
    const tag = t > 0 ? '-outer' : '-inner';
    const x = t > 0 ? 5.3 : 5;
    const flank = (m: Mesh): Mesh => (t > 0 ? m : mirrorX(m));
    part(
      'calf-panel' + tag,
      flank(
        panel(
          [x, -0.4, 14],
          [1, 0, 0],
          [
            [-3.3, -0.6],
            [-3.3, 3.8],
            [2.4, 3.8],
            [3.5, 2.4],
            [3.5, -2],
            [1.2, -4.2],
            [-1, -4.2],
          ],
          0.55,
        ),
      ),
    );
    part(
      'frame-calf-slot-low' + tag,
      flank(tile([x + 0.55, -0.2, 11.2], [1, 0, 0], 0.55, 1.6, 0.18, 0.15)),
    );
    part(
      'frame-calf-slot-top' + tag,
      flank(tile([x + 0.55, -2.6, 16.2], [1, 0, 0], 0.55, 1.6, 0.18, 0.15)),
    );
    part(
      'ankle-lug' + tag,
      flank(
        armour([
          [3.4, 1.4, 0.6],
          [4.9, 1.2, 0.6],
          [3.4, -2, 0.6],
          [4.9, -1.8, 0.6],
          [3.4, 1.6, 4.4],
          [4.9, 1.3, 4.2],
          [3.4, -2.2, 4.4],
          [4.9, -1.9, 4.2],
          [3.4, 0.6, 6],
          [4.7, 0.4, 5.8],
          [3.4, -1.2, 6],
          [4.7, -1, 5.8],
        ]),
      ),
    );
  }
  part(
    'calf-rear',
    panel(
      [0.1, -7.15, 14.6],
      [0, -1, 0.07],
      [
        [-2, -3.6],
        [-3, -2],
        [-3, 2],
        [-2, 3],
        [2, 3],
        [3, 2],
        [3, -2],
        [2, -3.6],
      ],
      0.6,
    ),
  );
  part(
    'frame-calf-rear-slot',
    tile([0.1, -7.9, 12.6], [0, -1, 0.07], 2.2, 0.6, 0.16, 0.15),
  );
  // Ribbed rams above the heel.
  part('frame-ram-bed', box(-3, 3, -3.4, -1, 1, 10, 0.4));
  for (const x of [-2, 0, 2])
    part(
      `frame-ram-${x < 0 ? 'in' : x ? 'out' : 'mid'}`,
      box(x - 0.7, x + 0.7, -4.7, -2.6, 2.4, 10.4, 0.3),
    );
  part(
    'ram-clamp',
    armour(
      loft([
        [1.2, -3.4, 3.4, -5.4, -1.4, 0.5],
        [3.6, -3.4, 3.4, -5.6, -1.4, 0.5],
      ]),
      { keep: [Z(3.6)] },
    ),
  );
}

export function leg(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'rl-' : 'll-') + name, m);
  const [hip, knee, ankle] = JOINTS[s];
  const side = onSide(s);
  const upper = alongLine(knee, hip);
  const lower = alongLine(ankle, knee);
  thigh((name, m) => part(name, upper(side(m))));
  part('frame-knee', xdrum(knee, 3.2, 9, s, 28));
  for (const t of [1, -1] as const) {
    const tag = t === s ? '-outer' : '-inner';
    const face: Vec3 = [knee[0] + 4.4 * t, knee[1], knee[2]];
    part('knee-ring' + tag, cover(face, [t, 0, 0], 3.4, 1));
    part('knee-hub' + tag, pin(face, [t, 0, 0], 1.75, 1));
  }
  // Rollers in the open top of the kneecap.
  for (const x of [-1.9, 0, 1.9])
    part(
      `frame-roller-${x < 0 ? 'a' : x ? 'c' : 'b'}`,
      xdrum([knee[0] + x, knee[1] + 0.9, knee[2] + 0.4], 3.7, 1.5, 1, 24),
    );
  lowerLeg((name, m) => part(name, lower(side(m))));
  foot(part, ankle, s);
}
