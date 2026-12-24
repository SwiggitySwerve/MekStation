import type { AddPart, Vec3 } from '../mesh';

import { alongLine } from '../plates';
import { at, fist, tile, X, Y, Z } from '../sculpt';
import { beam, mirrorX, type Side, xdrum } from '../shapes';
import { place } from '../solids';
import { hub, poised, shell, socket, tilt } from './form';
import { gauntlet } from './gauntlet';

/** Elbow pivots in the right-hand frame of each side. */
export function elbowOf(s: Side): { shoulder: Vec3; elbow: Vec3 } {
  const [sx, sy, sz] = poised([s * 23.4, 0.2, 84 + s]);
  const shoulder: Vec3 = [s * sx, sy, sz];
  const reach = s > 0 ? 15.6 : 9.1;
  const elbow: Vec3 = [
    shoulder[0] + reach,
    sy - 3,
    shoulder[2] - Math.sqrt(22.9 ** 2 - reach ** 2 - 9),
  ];
  return { shoulder, elbow };
}

export function arm(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) =>
    add((s > 0 ? 'ra-' : 'la-') + name, s > 0 ? m : mirrorX(m));
  const { shoulder, elbow } = elbowOf(s);
  const cap: AddPart = (name, m) => {
    const up = place(m, { at: [0, 0, s] });
    add((s > 0 ? 'ra-' : 'la-') + name, tilt(s > 0 ? up : mirrorX(up)));
  };
  cap('frame-axle', xdrum([23.4, 0.2, 84], 5.6, 10.7, 1, 16));
  cap(
    'pauldron',
    shell(
      [
        [79.6, 17.7, 26.4, -6.4, 6.9, 1.5],
        [82.7, 16.8, 26.8, -8.4, 8.6, 1.9],
        [87, 16.7, 26.8, -8.5, 8.4, 1.9],
        [90.8, 17, 26.2, -6.9, 6.3, 1.7],
        [92.2, 17.8, 24.6, -4.6, 4.4, 1.3],
      ],
      [X(24.3), Y(-3.4)],
    ),
  );
  // The outer half falls away in a wedge around the joint.
  cap(
    'pauldron-wing',
    shell(
      [
        [79.4, 24, 30, -5.4, 6, 1.6],
        [82.4, 24, 33.2, -7.2, 7.9, 2.3],
        [86.8, 24, 32.6, -7.3, 7.9, 2.4],
        [90.2, 24, 29, -5.9, 5.9, 1.8],
      ],
      [at([29.9, 0, 85], [1, 0, 0.22])],
    ),
  );
  cap(
    'shoulder-skirt',
    shell(
      [
        [77.2, 18.8, 28, -5.2, 5.4, 1.5],
        [79.9, 18, 29.3, -6.1, 6.6, 1.6],
      ],
      [X(24.3)],
    ),
  );
  socket(cap, 'shoulder-lamp', [20.2, 7.75, 88.6], [0, 1, 0.42], 1.35);
  for (const x of [20.6, 24.2])
    cap(
      'frame-piston-' + (x < 22 ? 'inner' : 'outer'),
      beam([x, -6.2, 77.4], [x, -7.4, 82.4], [1.5, 1.5], [1.2, 1.2], 0.4),
    );
  const upper = alongLine(elbow, shoulder);
  part(
    'frame-shoulder-ring',
    upper(
      shell([
        [15.2, -4.5, 4.5, -4.5, 4.5, 1.9],
        [20.6, -4.2, 4.2, -4.6, 4.6, 1.8],
      ]),
    ),
  );
  part(
    'upper',
    upper(
      shell(
        [
          [4.6, -3.9, 3.9, -4.3, 4.3, 1.5],
          [6.6, -4.9, 4.9, -5.1, 5.1, 1.9],
          [15, -4.8, 4.8, -5, 5, 1.9],
          [16.6, -4.2, 4.2, -4.5, 4.5, 1.7],
        ],
        [Z(7.8), X(-1.7), X(1.7)],
      ),
    ),
  );
  part('frame-elbow', xdrum(elbow, 4.7, 11.6, 1, 16));
  part(
    'elbow-guard',
    place(
      shell([
        [-3.6, -3.7, 3.7, -5.2, 0, 0.9],
        [0, -3.9, 3.9, -6.1, 0, 1],
        [3.6, -3.7, 3.7, -5.4, 0, 0.9],
      ]),
      { at: elbow },
    ),
  );
  for (const o of [1, -1])
    hub(
      part,
      'elbow-hub-' + (o > 0 ? 'outer' : 'inner'),
      [elbow[0] + o * 6, elbow[1], elbow[2]],
      [o, 0, 0],
      5.15,
      [0, 0.4, 1],
    );
  const fore: AddPart = (tag, m) => part(tag, place(m, { at: elbow }));
  gauntlet(fore);
  const wrist: Vec3 = [elbow[0] - 3.9, elbow[1] + 22, elbow[2] - 8.2];
  fist(part, 'hand-', wrist, [wrist[0], elbow[1], wrist[2]], 1, 1.1);
  fore(
    'frame-cuff',
    shell([
      [-11.8, -7, 0.2, 13, 22.8, 0.8],
      [-2.4, -7, 0.2, 13, 22.8, 0.8],
    ]),
  );
  fore('cuff-tab', tile([-7.1, 14.6, 1.8], [-1, 0, 0.1], 5.2, 2.4, 0.4, 0.25));
}
