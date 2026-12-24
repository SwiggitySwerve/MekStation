import type { AddPart, Vec3 } from '../mesh';

import { at, fist, plates, tile, X, Y, Z } from '../sculpt';
import { ball, box, facePart, ring, type Side, xdrum } from '../shapes';
import { limb, panel, shell } from './forms';

/** Bottom and top of the weapon tray below the forearm axis. */
const TRAY = [-11.5, -3.6];

/** The tray under the outer edge of the forearm. Its front end is flat. */
const tray = (z0: number, z1: number, grow = 0): Vec3[] => {
  const [x0, x1] = [1.9 - grow, 8.5 + grow];
  const [y0, y1] = [TRAY[0] - grow, TRAY[1]];
  return [
    [z0, 0.8],
    [z0 + 1.6, 0],
    [z1, 0],
  ].flatMap(([z, d]): Vec3[] => [
    [x0, y0 + 1.3 + d, z],
    [x0 + 1.3, y0 + d, z],
    [x1 - 1.3 - d, y0 + d, z],
    [x1 - d, y0 + 1.3 + d, z],
    [x1 - d, y1 - 1.2, z],
    [x1 - 1.2 - d, y1, z],
    [x0, y1, z],
  ]);
};

export function arm(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'ra-' : 'la-') + name, m);
  const shoulder: Vec3 = [23.8 * s, -0.5, 81.4];
  const elbow: Vec3 = s > 0 ? [30, -4, 67] : [-31, -4.4, 67];
  const wrist: Vec3 = s > 0 ? [33, 15, 64.6] : [-35.6, 14, 63.8];
  const upper = limb(elbow, shoulder, s);
  const lower = limb(elbow, wrist, s, [0, 0, 1]);
  part('frame-shoulder', xdrum([21.4 * s, -0.5, 81.4], 4.4, 6, s, 16));
  part(
    'shoulder-ring',
    facePart([20.2 * s, -0.5, 81.4], [s, 0, 0], ring(3, 4.9, 1.5, 0.3, 18)),
  );
  // Faceted block, folded toward the front, with a tall plate outboard.
  part(
    'upper',
    upper(
      plates(
        [
          [3.8, 0.78],
          [6.8, 1],
          [15, 1],
          [19.4, 0.72],
        ].flatMap(([z, k]): Vec3[] => [
          [-5 * k, 3.4 * k, z],
          [-1.6 * k, 6.2 * k, z],
          [3.2 * k, 5.4 * k, z],
          [5 * k, 2.6 * k, z],
          [5 * k, -3.8 * k, z],
          [3 * k, -6 * k, z],
          [-3.4 * k, -6 * k, z],
          [-5 * k, -4 * k, z],
        ]),
        { bevel: 0.36 },
      ),
    ),
  );
  part(
    'hatch',
    upper(
      shell(
        [
          [4.6, 3.6, 5.9, -2.6, 2.4, 0.7],
          [7, 3.6, 6.4, -4.4, 4.2, 0.8],
          [14.4, 3.6, 6.4, -4.4, 4.2, 0.8],
          [17.6, 3, 5.6, -2.8, 2.6, 0.7],
        ],
        { bevel: 0.32 },
      ),
    ),
  );
  part('frame-elbow', ball(elbow, 5, 14));
  // The elbow cuff wraps the joint above the forearm.
  part(
    'cuff',
    upper(
      shell(
        [
          [-1.6, -4.8, 5, -5.8, 5.6, 1.5],
          [-0.4, -5.5, 5.8, -6.6, 6.4, 1.6],
          [2.8, -5.4, 5.7, -6.4, 6.2, 1.6],
          [3.8, -4.7, 4.9, -5.6, 5.4, 1.5],
        ],
        { cuts: [Y(-1.4)], gap: 0.32, bevel: 0.32 },
      ),
    ),
  );
  // Box forearm in an upper and a lower half.
  part(
    'forearm',
    lower(
      shell(
        [
          [-6, -4.2, 4.2, -4.6, 3.4, 1.4],
          [-3.4, -5.2, 5.2, -5.6, 4.8, 1.5],
          [8.6, -5.2, 5.2, -5.6, 5, 1.5],
          [10.2, -4.7, 4.7, -5, 4.6, 1.5],
        ],
        { cuts: [Y(-0.6)], gap: 0.36, bevel: 0.34 },
      ),
    ),
  );
  for (const [i, z] of [-1, 5.6].entries())
    part(
      'frame-catch-' + i,
      lower(tile([5.15, -0.6, z], [1, 0, 0], 1.1, 1.3, 0.15, 0.08)),
    );
  // Round sleeve with long panels, closed by a collar at the wrist.
  part(
    'sleeve',
    lower(
      plates(
        [9, 16.9].flatMap((z) =>
          Array.from({ length: 16 }, (_, i): Vec3 => {
            const a = ((i + 0.5) * Math.PI) / 8;
            return [4.55 * Math.cos(a), 4.55 * Math.sin(a) - 0.1, z];
          }),
        ),
        {
          cuts: [X(1.75), X(-1.75), Y(-0.1)],
          gap: 0.32,
          depth: 0.45,
          bevel: 0.22,
        },
      ),
    ),
  );
  part(
    'collar',
    lower(facePart([0, -0.1, 16.6], [0, 0, 1], ring(3.2, 4.75, 1.9, 0.3, 18))),
  );
  part(
    'tray',
    lower(
      plates(tray(-3.4, 11), {
        bevel: 0.34,
        cuts: [Z(6.7), at([0, -8.1, 0], [0, 1, 0])],
        gap: 0.34,
      }),
    ),
  );
  // Side plate that joins the tray to the forearm above it.
  part('tray-web', lower(box(3.9, 7.1, -4.6, -1.7, -3.1, 9.8, 0.5)));
  // The flat end which carries the weapon, one closed plate.
  part('tray-end', lower(plates(tray(10.2, 13.4, 0.15), { bevel: 0.3 })));
  part(
    'frame-tray-vent',
    lower(tile([8.45, -6.2, 2.4], [1, 0, 0], 4.6, 1.9, 0.12, 0.1)),
  );
  for (let i = 0; i < 3; i++)
    part(
      'tray-fin-' + i,
      lower(box(7.9, 8.9, -7, -5.4, 0.75 + i * 1.3, 1.45 + i * 1.3, 0.1)),
    );
  part(
    'tray-pad',
    lower(
      panel([8.4, -8.6, 9], [1, 0, 0.0001], [3, 3.4], 0.32, 0.4, [0, 1, 0]),
    ),
  );
  // The hand sits a little high in the sleeve, clear of the tray's line of fire.
  const lift = (p: Vec3): Vec3 => [p[0] - s * 0.5, p[1], p[2] + 0.7];
  fist(part, 'frame-hand-', lift(wrist), lift(elbow), s, 1.3);
}
