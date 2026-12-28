import type { AddPart, Point2, Vec3 } from '../mesh';

import { at, neg, plates, tile, X, Y, Z } from '../sculpt';
import { box, facePart, ring, xdrum } from '../shapes';
import { drum } from '../solids';
import { octagon, panel, rim, shell, tunnel } from './forms';

/** The centre plates end where the breast folds back. */
const FOLD = 7.4;
const middle = [X(FOLD), neg(X(-FOLD))];
const beside = { rt: [neg(X(FOLD + 0.32))], lt: [X(-FOLD - 0.32)] } as const;

/** Mirrored outline seen from above, front to back, at one height. */
const plan = (z: number, half: readonly Point2[], k = 1): Vec3[] =>
  [-1, 1].flatMap((s) => half.map(([x, y]): Vec3 => [s * x * k, y, z]));

const breast = (front: number): Point2[] => [
  [FOLD, front],
  [15.2, front - 4.2],
  [19.2, front - 10],
  [19.2, -5.5],
  [14, -11.5],
];
/** Flat beside the bay, so that a weapon can stand there facing ahead. */
const belly = (k: number): Point2[] => [
  [FOLD, 12.4 * k],
  [13, 11.6 * k],
  [14.9 * k, 8.4],
  [14.9 * k, -4.6],
  [10.4, -9.2],
];
const sash: Point2[] = [
  [FOLD, 13.4],
  [12.4, 12.2],
  [15.7, 7.4],
  [15.7, -5],
  [10.6, -10.6],
];

export function torso(part: AddPart): void {
  const chest = [
    ...plan(74.2, breast(11.2), 0.86),
    ...plan(78.4, breast(14.6)),
    ...plan(84.8, breast(13.6), 0.985),
    ...plan(88, breast(8.2), 0.72),
  ];
  const waist = [
    ...plan(64, belly(1)),
    ...plan(70, belly(1)),
    ...plan(75, belly(0.95)),
  ];
  const belt = [
    ...plan(56.2, sash, 0.86),
    ...plan(58, sash, 0.98),
    ...plan(64.7, sash),
  ];
  part('ct-chest', plates(chest, { bevel: 0.36, keep: middle }));
  part('ct-belly', plates(waist, { bevel: 0.34, keep: middle }));
  part(
    'ct-belt',
    plates(belt, { bevel: 0.32, keep: middle, cuts: [X(-2.6), X(2.6)] }),
  );
  for (const [side, s] of [
    ['rt', 1],
    ['lt', -1],
  ] as const) {
    const keep = beside[side];
    part(side + '-chest', plates(chest, { bevel: 0.36, keep }));
    part(
      side + '-belly',
      plates(waist, { bevel: 0.34, keep, cuts: [Y(6.4)], gap: 0.34 }),
    );
    part(
      side + '-belt',
      plates(belt, {
        bevel: 0.32,
        keep,
        cuts: [X(s * 11.6), Y(4.6), Y(-2.8)],
        gap: 0.38,
      }),
    );
    // Clasps: one at the bay, one on the seam of the outer segments.
    part(
      side + '-clasp',
      tile([s * 8.6, 13, 61], [s * 0.12, 1, 0], 1.3, 1.7, 0.6, 0.2),
    );
    part(
      side + '-frame-clasp',
      tile([s * 11.4, 12.6, 63.7], [s * 0.3, 1, 0], 2.4, 0.8, 0.25, 0.12),
    );
  }
  part(
    'ct-frame-core',
    shell([
      [56.3, -11, 11, -8.6, 8, 3],
      [86, -11, 11, -9, 8, 3],
    ]),
  );
  part('ct-rib', box(-1.5, 1.5, 12, 15.3, 78.7, 84.4, 0.35));
  part('ct-rib-cap', tile([0, 12.4, 85.6], [0, 0.5, 1], 3.4, 2.8, 0.5, 0.3));
  for (const s of [1, -1])
    part(
      'ct-strap-' + (s > 0 ? 0 : 1),
      tile([s * 6, 11.2, 86.5], [s * 0.1, 0.52, 1], 1.7, 3.4, 0.45, 0.25),
    );
  bay(part);
  pods(part);
  back(part);
}

/** The framed equipment bay from the breast down to the belt. */
function bay(part: AddPart): void {
  const on = (m: ReturnType<typeof rim>) =>
    facePart([0, 0, 68.8], [0, 1, 0], m);
  part('ct-bay', on(rim(octagon(14, 17.6, 2.3), 2.1, 9, 15.7, 0.42)));
  part('ct-frame-bay', on(box(-5.4, 5.4, 9, 13.2, -7.2, 7.2, 0.3)));
  const inset = (
    name: string,
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    y = 14.3,
  ) => part('ct-' + name, on(box(x0, x1, 12.4, y, z0, z1, 0.18)));
  inset('bay-door', 0.45, 4.6, 0.9, 6.3, 14.5);
  inset('bay-block', 1.9, 4.6, -6.3, 0.5);
  inset('bay-rail', 0.45, 1.5, -6.3, 0.5, 13.9);
  for (let i = 0; i < 4; i++)
    inset('bay-fin-' + i, -4.6 + i * 1.18, -3.8 + i * 1.18, 2.7, 6.3);
  inset('bay-plate', -3, 0.05, -6.3, 2.3);
  inset('bay-edge', -4.6, -3.4, -6.3, 2.3, 13.9);
  for (const z of [-0.6, -3.7])
    part(
      'ct-frame-dial-' + (z > -2 ? 0 : 1),
      on(facePart([-1.45, 14, z], [0, 1, 0], drum(0.72, 0.5, 12))),
    );
  part(
    'ct-bay-foot',
    plates(
      tunnel([
        [9, -5.4, 5.4, 56.25, 62.4, 1.5],
        [14.6, -4.9, 4.9, 56.4, 62.4, 1.4],
      ]),
      { bevel: 0.32 },
    ),
  );
  part('ct-frame-foot', box(-1.9, 1.9, 13.4, 14.75, 56.9, 59.4, 0.12));
  for (let i = 0; i < 4; i++)
    part(
      'ct-foot-fin-' + i,
      box(-1.75 + i * 1, -1.25 + i * 1, 14.2, 15.1, 56.8, 59.5, 0.1),
    );
}

/** Upright pods close the breast before each shoulder; the left one is slotted. */
function pods(part: AddPart): void {
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'rt-' : 'lt-';
    const span = (a: number, b: number): Point2 => [s * 16.2 - a, s * 16.2 + b];
    part(
      side + 'pod',
      shell(
        [
          [73.6, ...span(2.4, 2.4), -2, 9.2, 0.9],
          [75, ...span(3.2, 3.2), -3, 11.1, 1],
          [84.4, ...span(3.2, 3.2), -3, 11, 1],
          [86.6, ...span(2.4, 2.4), -3, 8.4, 1],
        ],
        { bevel: 0.32, cuts: [Y(3.6)], gap: 0.34 },
      ),
    );
  }
  const on = (m: ReturnType<typeof rim>) =>
    facePart([-16.5, 11, 79.8], [0, 1, 0], m);
  part('lt-slot', on(rim(octagon(4.8, 8.2, 0.9), 0.7, -0.7, 0.8, 0.2)));
  part('lt-frame-slot', on(box(-1.85, 1.85, -0.6, 0.2, -3.5, 3.5, 0.15)));
  for (let i = 0; i < 3; i++)
    part(
      'lt-slot-bar-' + i,
      on(box(-1.6 + i * 1.2, -0.8 + i * 1.2, -0.3, 0.6, -3.5, 3.5, 0.12)),
    );
}

function back(part: AddPart): void {
  part(
    'ct-back',
    shell(
      [
        [72.4, -7.2, 7.2, -12.6, -6, 1.4],
        [74.4, -7.2, 7.2, -15, -6, 1.6],
        [83, -7.2, 7.2, -15, -6, 1.6],
        [87, -6.6, 6.6, -11.8, -4, 1.4],
      ],
      { cuts: [X(-3.6), X(0), X(3.6)], bevel: 0.34 },
    ),
  );
  part('ct-back-lower', panel([0, -9.4, 68], [0, -1, 0], [12.6, 7], 1.2, 1.2));
  const vent = (m: ReturnType<typeof rim>) =>
    facePart([0, -10.5, 68], [0, -1, 0], m);
  part('ct-back-vent', vent(rim(octagon(6.4, 4.6, 0.5), 0.7, -0.4, 0.6, 0.16)));
  part('ct-frame-vent', vent(box(-2.5, 2.5, -0.3, 0.2, -1.6, 1.6, 0.1)));
  for (let i = 0; i < 4; i++)
    part(
      'ct-vent-fin-' + i,
      vent(box(-2.1 + i * 1.2, -1.5 + i * 1.2, -0.2, 0.45, -1.65, 1.65, 0.1)),
    );
  part(
    'rt-hatch',
    shell(
      [
        [70.4, 9, 17.4, -13.2, -6, 1.2],
        [72, 8.4, 17.8, -14.6, -6, 1.3],
        [80.6, 8.4, 17.8, -14.6, -6, 1.3],
      ],
      { bevel: 0.32 },
    ),
  );
  const hatch = (m: ReturnType<typeof rim>) =>
    facePart([13.1, -14.6, 76.2], [0, -1, 0], m);
  part('rt-hatch-rim', hatch(rim(octagon(5.2, 7, 0.9), 0.8, -0.5, 0.6, 0.18)));
  part('rt-frame-hatch', hatch(box(-1.85, 1.85, -0.5, 0.15, -2.75, 2.75, 0.1)));
  part(
    'lt-pack',
    shell(
      [
        [70.6, -16.6, -8, -13, -6, 1.2],
        [80.6, -17, -7.8, -13.8, -6, 1.2],
      ],
      { cuts: [Z(75.6)] },
    ),
  );
}

/** The ribbed cooling drum across the unit's left rear shoulder. */
export function exchanger(part: AddPart): void {
  const y = -11.6;
  const z = 88.6;
  part('lt-frame-drum', xdrum([-14, y, z], 4.3, 14.8, -1, 18));
  for (let i = 0; i < 5; i++)
    part('lt-drum-' + i, xdrum([-8.7 - i * 2.6, y, z], 4.95, 2.05, -1, 20));
  part(
    'lt-drum-cap',
    facePart([-20.2, y, z], [-1, 0, 0], ring(3.3, 4.95, 1.9, 0.35, 20)),
  );
  part('lt-drum-lid', facePart([-20.2, y, z], [-1, 0, 0], drum(3, 1.35, 16)));
  part(
    'lt-drum-saddle',
    shell(
      [
        [79.6, -18, -8, -15, -5, 1.4],
        [87.5, -17, -9, -14, -8, 1.4],
      ],
      { keep: [at([0, -5, 86], [0, 0.6, 1])] },
    ),
  );
}
