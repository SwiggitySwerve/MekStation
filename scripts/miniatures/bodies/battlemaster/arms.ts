import {
  add as offset,
  mul,
  unit,
  type AddPart,
  type Point2,
  type Vec3,
} from '../mesh';
import { alongLine } from '../plates';
import { at, loft, plates, tile, Z } from '../sculpt';
import { ball, facePart, mx, type Side } from '../shapes';
import { drum, place } from '../solids';
import { glove } from './hand';
import { framed, oct, panel } from './trim';

const UPPER = 14.2;
const FORE = 16.6;

/** How far a level of the shoulder guard shifts: it hangs back as it drops. */
const lean = (z: number): number => (77 - z) * 0.16;

/** Shoulder guard: a cap over the joint and a skirt hanging outside it, each a
 * front outline drawn fore and aft. */
function guard(part: AddPart, s: Side): void {
  const m = mx(s);
  const wall = (
    outline: readonly (readonly [number, number])[],
    y0: number,
    y1: number,
  ): Vec3[] =>
    outline.flatMap(([x, z]): Vec3[] => [
      m([x, y0 - lean(z), z]),
      m([x, y1 - lean(z), z]),
    ]);
  const crisp = { gap: 0.32, bevel: 0.4 };
  part(
    'guard-cap',
    plates(
      wall(
        [
          [18.9, 75.8],
          [18.9, 84.4],
          [21.2, 87.2],
          [25.4, 87.4],
          [33.7, 79.5],
          [31, 73.8],
          [23.6, 74.6],
        ],
        -13.8,
        4,
      ),
      // The front plate stands apart from the roof behind it.
      { cuts: [at([0, 1.6, 77], [0, 1, -0.16])], ...crisp },
    ),
  );
  part(
    'guard-skirt',
    plates(
      wall(
        [
          [28.6, 79],
          [34, 78.9],
          [34.7, 73.2],
          [32.8, 69.2],
          [30.2, 70.6],
          [27.4, 75.4],
        ],
        -13.4,
        3.6,
      ),
      { cuts: [Z(72.2), at([0, 1.6, 77], [0, 1, -0.16])], ...crisp },
    ),
  );
  // Raised ribs run down the slope of the roof.
  const slope: Vec3 = [s * 0.69, 0, 0.724];
  const fall: Vec3 = [-s * 8.3, 1.26, 7.9];
  for (let i = 0; i < 6; i++) {
    const z = 83.5;
    const p = m([29.5, -12 + i * 2.35 - lean(z), z]);
    part(`guard-rib-${i + 1}`, tile(p, slope, 1.45, 9.6, 0.7, 0.3, fall));
  }
  // Hatch on the flat top.
  part(
    'guard-hatch',
    tile(m([23.4, -6.4 - lean(87.3), 87.3]), [0, 0, 1], 3, 8, 0.8, 0.35),
  );
  // Outer wall: a framed field with two upright bars.
  const wallDir: Vec3 = [s, 0, 0.12];
  const field = (y: number): Vec3 => m([34.4, y - lean(75.6), 75.6]);
  part('guard-field', framed(field(-5), wallDir, oct(8.6, 5, 1), { t: 0.45 }));
  for (const t of [-1, 1])
    part(
      t < 0 ? 'guard-bar-rear' : 'guard-bar-front',
      tile(field(-5 + t * 1.75), wallDir, 2.3, 3.2, 0.35, 0.25),
    );
  part(
    'guard-boss',
    facePart(m([23.6, 3.6, 79.6]), [0, 1, -0.16], drum(1.9, 1.5, 24)),
  );
  part(
    'guard-tab',
    tile(m([24.4, 4 - lean(76), 76]), [0, 1, -0.16], 3.4, 1.5, 0.5, 0.3),
  );
  // A field beside the boss in front, a broader one behind.
  const outline = (points: readonly (readonly [number, number])[], x: number) =>
    points.map(([u, z]): Point2 => [(u - x) * s, z - 79.4]);
  part(
    'guard-face',
    framed(
      m([29, 4 - lean(79.4), 79.4]),
      [0, 1, -0.16],
      outline(
        [
          [26.8, 77],
          [26.8, 82.4],
          [28, 83.2],
          [31.6, 79.6],
          [30.4, 76.2],
          [28.6, 75.8],
        ],
        29,
      ),
      { t: 0.35, width: 0.4 },
    ),
  );
  part(
    'guard-back',
    framed(
      m([25.4, -13.8 - lean(79.4), 79.4]),
      [0, -1, 0.16],
      // Seen from behind the outline runs the other way.
      outline(
        [
          [20.6, 77.2],
          [20.6, 83.6],
          [22, 85],
          [25, 85],
          [30.2, 79.8],
          [29, 76.2],
        ],
        25.4,
      ).map(([u, z]): Point2 => [-u, z]),
      { t: 0.4, width: 0.45 },
    ),
  );
}

/** The unit's RIGHT arm reaches forward, level, for the gun in its hand. The
 * LEFT one hangs, elbow back. */
export function arm(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'ra-' : 'la-') + name, m);
  const shoulder: Vec3 = [s * 24, -5, 77.2];
  const elbow = offset(
    shoulder,
    mul(unit(s > 0 ? [3, -1.6, -13.4] : [-4.4, -5.4, -11.6]), UPPER),
  );
  const wrist = offset(
    elbow,
    mul(unit(s > 0 ? [0.4, 17, 0] : [-0.4, 4.2, -17]), FORE),
  );
  part('frame-shoulder', ball(shoulder, 4.6, 20));
  guard(part, s);

  const upper = alongLine(elbow, shoulder);
  part(
    'upper',
    upper(
      plates(
        loft([
          [0.4, -3.8, 3.8, -4, 3.8, 1.2],
          [3, -4.8, 4.8, -4.8, 4.6, 1.5],
          [9, -4.5, 4.5, -4.7, 4.6, 1.5],
          [12, -3.6, 3.6, -3.8, 3.8, 1.2],
        ]),
        { cuts: [Z(3)], gap: 0.3, bevel: 0.35 },
      ),
    ),
  );
  part(
    'upper-plate',
    upper(panel([0, 4.55, 6.4], [0, 1, 0], oct(5.4, 4.6, 0.9), { t: 0.4 })),
  );
  part('frame-elbow', ball(elbow, 3.4, 20));

  const fore = alongLine(wrist, elbow, s > 0 ? [0, 0, 1] : [0, 1, 0]);
  part(
    'forearm',
    fore(
      plates(
        loft([
          [0, -4.6, 4.6, -5, 4.8, 1.4],
          [2.4, -5.6, 5.6, -6, 5.8, 1.7],
          [12.6, -5.9, 5.9, -6.4, 6, 1.8],
          [17, -4.6, 4.6, -5.2, 4.4, 1.6],
          [19.4, -3.4, 3.4, -4.4, 2, 1.3],
        ]),
        { cuts: [Z(2.5), Z(13.2)], gap: 0.32, bevel: 0.4 },
      ),
    ),
  );
  // Slanted plate on the face the arm shows ahead (left) or up (right).
  part(
    'forearm-field',
    fore(
      framed(
        [0, 5.95, 7.8],
        [0, 1, 0.02],
        (
          [
            [-3.4, -4],
            [3.2, -4],
            [3.2, 4],
            [0.4, 4],
            [-3.4, -0.6],
          ] as const
        ).map(([x, z]) => [x * s, z]),
        { t: 0.35, width: 0.45 },
      ),
    ),
  );
  // Gun housing outside the forearm: its long flat wall takes the small guns.
  part(
    'forearm-panel',
    fore(
      place(
        plates(
          loft([
            [2.4, 4, 6.8, -3.4, 3.2, 0.8],
            [3.6, 4, 7.6, -4, 3.8, 0.9],
            [13, 4, 7.6, -4, 3.8, 0.9],
            [15, 4, 6.6, -3.4, 3.2, 0.8],
          ]),
          { bevel: 0.35 },
        ),
        { scale: [s, 1, 1] },
      ),
    ),
  );
  for (const y of [-2, 1.8])
    part(
      y < 0 ? 'forearm-clip-rear' : 'forearm-clip-front',
      fore(tile([s * 6.4, y, 15], [s * 0.7, 0, 0.7], 1.3, 2.6, 0.5, 0.3)),
    );
  for (const x of [-2.2, 2.2])
    part(
      x < 0 ? 'forearm-ridge-1' : 'forearm-ridge-2',
      fore(tile([x, -6.3, 8], [0, -1, 0], 1.5, 6.4, 0.6, 0.35)),
    );
  glove(part, s, (mesh) => fore(place(mesh, { at: [0, 0, 0.8] })));
}
