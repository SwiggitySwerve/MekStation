import { sub, type AddPart, type Vec3 } from '../mesh';
import { alongLine } from '../plates';
import { at, loft, neg, plates, sym, tile, vent, X, Z } from '../sculpt';
import { ball, facePart, mx, xdrum, type Side } from '../shapes';
import { drum, hull } from '../solids';
import { foot } from './foot';
import { framed, oct, panel } from './trim';

const THIGH = 22.6;
const SHIN = 20.2;
const crisp = { gap: 0.3, bevel: 0.35 };

/** The knee bends forward in the plane of the leg; both legs share lengths. */
function kneeOf(hip: Vec3, ankle: Vec3, x: number): Vec3 {
  const [, dy, dz] = sub(hip, ankle);
  const d = Math.hypot(dy, dz);
  const a = SHIN ** 2 - (x - ankle[0]) ** 2;
  const b = THIGH ** 2 - (x - hip[0]) ** 2;
  const reach = (d * d + a - b) / (2 * d);
  const bend = Math.sqrt(a - reach * reach);
  return [
    x,
    ankle[1] + (reach * dy + bend * dz) / d,
    ankle[2] + (reach * dz - bend * dy) / d,
  ];
}

/** Raised plate on a knee housing: a long hexagon standing on its end. */
const lozenge = (k: number, y: number): Vec3[] =>
  (
    [
      [-1.8, -4.8],
      [1.8, -4.8],
      [3.2, -1.7],
      [3.2, 2.2],
      [1.5, 4.7],
      [-1.5, 4.7],
      [-3.2, 2.2],
      [-3.2, -1.7],
    ] as const
  ).flatMap(([x, z]): Vec3[] => [
    [x * k, -0.7, z * k],
    [x * k, y, z * k],
  ]);

function thigh(
  part: AddPart,
  s: Side,
  set: ReturnType<typeof alongLine>,
): void {
  part(
    'thigh',
    set(
      plates(
        loft([
          [2.6, -5, 5, -4.6, 4.8, 1.5],
          [6.4, -5.9, 5.9, -5.8, 5.8, 1.7],
          [16.5, -6.1, 6.1, -6.4, 6.1, 1.9],
          [21, -4.8, 4.8, -5, 5, 1.8],
        ]),
        { cuts: [Z(10.4)], ...crisp },
      ),
    ),
  );
  part(
    'thigh-plate',
    set(
      panel(
        [0, 5.95, 14.2],
        [0, 1, -0.03],
        [
          [-4, 5],
          [-4, -3.4],
          [-2.9, -3.4],
          [-2.2, -5],
          [2.2, -5],
          [2.9, -3.4],
          [4, -3.4],
          [4, 5],
        ],
        { t: 0.4 },
      ),
    ),
  );
  for (const t of [1, -1])
    part(
      t > 0 ? 'thigh-stud-right' : 'thigh-stud-left',
      set(tile([t * 2.6, 6.25, 11.4], [0, 1, -0.03], 1.3, 1.5, 0.45, 0.25)),
    );
  // Guard over the knee: a lip with a dark slot under it.
  part('thigh-lip', set(tile([0, 5.7, 7], [0, 1, 0.2], 6.4, 1.8, 0.8, 0.4)));
  part(
    'frame-thigh-slot',
    set(tile([0, 5.55, 5.3], [0, 1, -0.26], 5, 1.5, 0.2, 0.2)),
  );
  part(
    'thigh-side',
    set(
      plates(
        loft([
          [1.2, 4, 6.4, -3.2, 2.8, 0.8],
          [4.6, 4, 7.3, -5, 4.2, 1],
          [15, 4, 7.3, -5.2, 4.2, 1],
        ]).map(mx(s)),
        { cuts: [Z(9.2)], ...crisp },
      ),
    ),
  );
  part(
    'thigh-side-panel',
    set(panel([s * 7.3, -0.5, 5.7], [s, 0, 0], oct(5.4, 4.4, 1), { t: 0.45 })),
  );
  part(
    'thigh-back',
    set(framed([0, -6.25, 14.4], [0, -1, -0.06], oct(6.4, 6, 1.2))),
  );
}

function shin(part: AddPart, set: ReturnType<typeof alongLine>): void {
  // One shell that widens downward: a front plate between two wings.
  part(
    'shin',
    set(
      plates(
        loft([
          [2.8, -6, 6, -3.6, 7.4, 1.6],
          [4.2, -6.6, 6.6, -4.4, 8.7, 1.8],
          [6, -6.6, 6.6, -5, 8.8, 1.8],
          [14.6, -5.4, 5.4, -5.8, 7.9, 1.6],
          [21, -4.4, 4.4, -5, 4.6, 1.5],
        ]),
        {
          cuts: [
            Z(6),
            at([3.5, 0, 6], [1, 0, 0.09]),
            neg(at([-3.5, 0, 6], [-1, 0, 0.09])),
          ],
          ...crisp,
        },
      ),
    ),
  );
  for (const t of [1, -1])
    part(
      t > 0 ? 'shin-stud-right' : 'shin-stud-left',
      set(tile([t * 3, 8.7, 4.9], [0, 1, 0], 0.8, 1.4, 0.4, 0.2)),
    );
  part(
    'shin-field',
    set(
      framed(
        [0, 8.35, 10],
        [0, 1, 0.105],
        [
          [-2.2, -3.2],
          [2.2, -3.2],
          [2.2, 2.4],
          [1.5, 3.2],
          [-1.5, 3.2],
          [-2.2, 2.4],
        ],
        { t: 0.35, width: 0.4 },
      ),
    ),
  );
  // Faceted kneecap lying on the shin, notched by a sunken triangle.
  part(
    'kneecap',
    set(
      plates(
        sym([
          [3.2, 6.6, 27.4],
          [4.4, 8.4, 25],
          [4.7, 9.2, 18.8],
          [3, 8.7, 13.6],
          [4.6, 4, 27],
          [5.7, 5.2, 24.6],
          [5.9, 5.4, 18.4],
          [4.6, 4.6, 13.6],
          [5.2, 1, 23],
          [5.2, 1, 16],
        ]),
        { cuts: [Z(24.7), X(0)], gap: 0.26, bevel: 0.35 },
      ),
    ),
  );
  part(
    'kneecap-notch',
    set(
      framed(
        [0, 8.72, 22.2],
        [0, 1, 0.128],
        [
          [-3, 1.6],
          [3, 1.6],
          [0.4, -1.7],
          [-0.4, -1.7],
        ],
        { t: 0.35, width: 0.38 },
      ),
    ),
  );
  part(
    'kneecap-wedge',
    set(
      panel(
        [0, 8.72, 22.2],
        [0, 1, 0.128],
        [
          [-2.6, 1.4],
          [2.6, 1.4],
          [0.2, -1.4],
          [-0.2, -1.4],
        ],
        { t: 0.1 },
      ),
    ),
  );
  // Knee housings on both sides: broad and round above, narrow at the ankle.
  for (const t of [1, -1] as const) {
    const n = t > 0 ? '-right' : '-left';
    const pod = [
      [4.2, 0],
      [6.6, 0],
      [7.3, 0.8],
    ].flatMap(([x, d]) =>
      (
        [
          [-0.4, 16.4, 7.2],
          [0, 6.2, 3.7],
        ] as const
      ).flatMap(([y, z, r]) =>
        Array.from({ length: 16 }, (_, i): Vec3 => {
          const a = ((i + 0.5) / 8) * Math.PI;
          return [t * x, y + (r - d) * Math.cos(a), z + (r - d) * Math.sin(a)];
        }),
      ),
    );
    part('pod' + n, set(hull(pod)));
    const face = (y: number, z: number): Vec3 => [t * 7.3, y, z];
    const tilt: Vec3 = [0, 0.5, 1];
    const lay = (points: Vec3[]) =>
      set(
        facePart(
          face(-0.2, 16.6),
          [t, 0, 0],
          plates(points, { bevel: 0.3 }),
          tilt,
        ),
      );
    part('boss' + n, lay(lozenge(1.1, 0.7)));
    part('boss-cap' + n, lay(lozenge(0.72, 1.25)));
    part(
      'pivot' + n,
      set(facePart(face(0, 6), [t, 0, 0], drum(1.35, 0.6, 20))),
    );
  }
  part(
    'frame-calf',
    set(tile([0, -5.6, 11.6], [0, -1, -0.06], 5, 5, 0.1, 0.3)),
  );
  part(
    'calf-rim',
    set(framed([0, -5.6, 11.6], [0, -1, -0.06], oct(6.2, 6.4, 1), { t: 0.5 })),
  );
  part('calf-vent', set(vent([0, -5.6, 11.6], [0, -1, -0.06], 4.8, 5, 4)));
}

export function leg(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'rl-' : 'll-') + name, m);
  // The LEFT leg leads.
  const hip: Vec3 = [s * 10.4, -1.5, 48.6];
  const ankle: Vec3 = [s * 13, s > 0 ? -10 : 1.6, 8];
  const knee = kneeOf(hip, ankle, s * 11.8);
  part('frame-hip', ball(hip, 5, 20));
  thigh(part, s, alongLine(knee, hip));
  part('frame-knee', xdrum(knee, 3.9, 9.8, s, 24));
  shin(part, alongLine(ankle, knee));
  part('frame-ankle', ball(ankle, 4.4, 20));
  foot(part, ankle, s);
}
