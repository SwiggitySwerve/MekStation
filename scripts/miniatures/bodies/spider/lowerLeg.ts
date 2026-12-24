import {
  type AddPart,
  type Mesh,
  type Vec3,
  add as offset,
  mul,
} from '../mesh';
import { bevelled, inset, planesOf } from '../plates';
import { at, loft, plates, round, X, Y, Z, neg } from '../sculpt';
import { xdrum, facePart, type Side } from '../shapes';
import { hull, lathe, place } from '../solids';
import { form, oval, shell } from './forms';
import { limbPart, limbScale, segment } from './segments';

function foot(part: AddPart, at: Vec3, s: Side): void {
  const put = (name: string, m: Mesh) =>
    part(
      name,
      place(m, {
        at: [at[0], at[1], 0],
        rot: [0, 0, -s * 9],
        scale: 1.12 * limbScale,
      }),
    );
  put(
    'heel',
    form([
      [0, 4.8, -5.6, 3.2],
      [1, 5.1, -6, 4],
      [3.7, 4.7, -5, 4.5],
      [5, 3.6, -3.6, 3.9],
    ]),
  );
  put(
    'spur',
    form([
      [0, 1.75, -9, -3],
      [0.65, 2.25, -9.55, -2.85],
      [1.84, 2.29, -9.3, -2.6],
      [3.1, 1.92, -6.7, -2],
    ]),
  );
  put(
    'instep',
    shell([
      [2, -2.22, 2.22, 1, 6.65],
      [6.45, -2.35, 2.35, 1, 6.25],
      [8.32, -1.75, 1.75, 0, 4.55],
    ]),
  );
  for (const t of [-1, 1]) {
    const toe = (name: string, m: Mesh) =>
      put(
        'toe-' + t + '-' + name,
        place(m, { at: [2.87 * t, 0, 0], rot: [0, 0, -t * 6] }),
      );
    toe(
      'root',
      shell(
        [
          [0, -2.15, 2.15, 1, 7.65],
          [3.25, -2.26, 2.26, 1, 8.26],
          [4.5, -2.14, 2.14, 1, 7.84],
          [5.18, -1.88, 1.88, 1, 4.8],
        ],
        0.42,
      ),
    );
    toe(
      'end',
      shell(
        [
          [0, -1.52, 1.52, 6.8, 13.39, 0.55],
          [1.82, -1.51, 1.51, 6.8, 13.28, 0.57],
          [3.57, -1.98, 1.98, 6.84, 8.32, 0.64],
        ],
        0.35,
      ),
    );
  }
}

export const shin = 27.5;
export function lowerLeg(
  part: AddPart,
  knee: Vec3,
  ankle: Vec3,
  s: Side,
): void {
  const lower = segment(ankle, knee);
  part('frame-knee', oval(knee, mul([4, 4.3, 4.1], limbScale)));
  part(
    'frame-hinge',
    facePart(
      offset(knee, mul([-3.52, -2.37, 0.04], limbScale)),
      [1, 0, 0],
      limbPart(
        lathe(
          [
            [0, 0],
            [2.51, 0],
            [2.93, 0.41],
            [2.93, 6.63],
            [2.51, 7.04],
            [0, 7.04],
          ],
          24,
        ),
      ),
    ),
  );
  part(
    'cap',
    hull(
      round(
        offset(knee, mul([0, 2.64, -0.48], limbScale)),
        mul([3.13, 2.1, 4.22], limbScale),
      ).dome(-90, 32, 9),
    ),
  );
  for (const t of [-1, 1] as const)
    part(
      'pivot-' + t,
      xdrum(
        offset(knee, mul([3.05 * t, 2.76, 0.14], limbScale)),
        1.23 * limbScale,
        1.27 * limbScale,
        t,
        24,
      ),
    );
  const calf = loft([
    [6.85, -3.78, 3.78, -4.32, 3.75, 1.55],
    [11, -4.35, 4.35, -5.1, 4.35, 1.6],
    [16, -5.1, 5.1, -6.95, 4.8, 2.1],
    [20.8, -5.35, 5.35, -7.6, 4.95, 2],
    [24.9, -4.95, 4.95, -6.1, 4.78, 1.85],
    [shin, -3.72, 3.72, -3.9, 3.1, 1.4],
  ]);
  const hingeCut = at([0, -3.1, 25.4], [0, -0.33, 1]);
  part(
    'calf',
    lower(
      plates(calf, {
        keep: [neg(Y(-3.1)), hingeCut],
        cuts: [Z(12.3), at([0, 3.02, 17], [0, 1, -0.065])],
        gap: 0.33,
        bevel: 0.56,
      }),
    ),
  );
  // Cut a long aperture through the rear armour, leaving the inset
  // core visible around a narrower panel that follows the calf bulge.
  const rear = [...planesOf(calf), hingeCut];
  const skin = [...rear, Y(-3.3)];
  const aperture = [X(2.04), neg(X(-2.04)), neg(Z(13.9)), Z(23.25)];
  const frame: Mesh = [];
  const rail = [...skin, neg(Z(12.47))];
  for (const edge of aperture) {
    frame.push(...bevelled([...rail, neg(edge)], 0.42));
    rail.push(...inset([edge], 0.22));
  }
  part('calf-rim', lower([...frame, ...bevelled([...skin, Z(12.13)], 0.45)]));
  part(
    'frame-calf-bed',
    lower(bevelled([...inset(rear, 0.72), Y(-2.05)], 0.24)),
  );
  part(
    'calf-panel',
    lower(
      bevelled([...inset(rear, 0.44), Y(-3.3), ...inset(aperture, 0.58)], 0.44),
    ),
  );
  part(
    'cuff',
    lower(
      plates(
        loft([
          [0.15, -4.45, 4.45, -4.95, 4.65, 1.9],
          [1.8, -4.55, 4.55, -5.15, 4.75, 1.9],
          [7.95, -4.02, 4.02, -4.65, 4.16, 1.6],
        ]),
        { cuts: [Z(2.45), Z(6.23)], gap: 0.3, bevel: 0.4 },
      ),
    ),
  );
  part('frame-ankle', oval(ankle, mul([3.8, 4.15, 3.55], limbScale)));
  foot(part, ankle, s);
}
