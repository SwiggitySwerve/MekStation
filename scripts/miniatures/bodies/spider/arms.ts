import {
  type AddPart,
  type Mesh,
  type Vec3,
  add as offset,
  mul,
  mapVertices,
  sub,
  unit,
} from '../mesh';
import { at, fist, loft, plates, tile, Y, Z } from '../sculpt';
import { beam, turned, facePart, type Side } from '../shapes';
import { hull, place } from '../solids';
import { form, oval } from './forms';
import { limbPart, limbScale, segment } from './segments';
export function arm(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'ra-' : 'la-') + name, m);
  const shoulder: Vec3 = [s * 11.725, 5.5, s > 0 ? 79.35 : 81.75];
  const len = 15.8,
    L = 15.6;
  const elbow = offset(
    shoulder,
    mul(unit(s > 0 ? [9.1, -5, -12.5] : [-10.5, -4.2, -8.65]), len * limbScale),
  );
  const wrist = offset(
    elbow,
    mul(unit(s > 0 ? [1.45, 16, -1.6] : [0.85, 4.5, -16]), L * limbScale),
  );
  const pauldron = loft([
    [-5.5, -3.6, 3.6, -4.7, 4.9, 1.4],
    [-3.9, -4.7, 4.7, -5.6, 5.9, 1.6],
    [2.55, -5.17, 5.17, -6.15, 5.9, 1.85],
    [4.75, -4.5, 4.5, -5.25, 5, 1.65],
    [5.65, -3.25, 3.25, -3.9, 3.85, 1.55],
  ]);
  const cap = (m: Mesh) =>
    place(m, { at: shoulder, scale: limbScale, rot: [-9, s * 13, -s * 9] });
  part(
    'shoulder',
    cap(plates(pauldron, { cuts: [Z(2.43), Y(2.95)], gap: 0.36, bevel: 0.61 })),
  );
  part(
    'frame-lamp',
    cap(tile([-s * 1.85, 5.91, 0.6], [0, 1, 0], 2.35, 1.35, 0.29, 0.23)),
  );
  part(
    'glass-lamp',
    cap(tile([-s * 1.85, 6.22, 0.6], [0, 1, 0], 1.58, 0.76, 0.12, 0.14)),
  );
  const upper = segment(elbow, shoulder);
  part(
    'frame-upper',
    upper(
      turned(
        [0, 0, 0],
        [
          [0, 0],
          [2.86, 0],
          [3.2, 4.1],
          [3.45, 5.25],
          [3.55, len],
          [0, len],
        ],
        24,
      ),
    ),
  );
  part(
    'upper-sleeve',
    upper(
      turned(
        [0, 0, 0],
        [
          [0, 2.4],
          [3.12, 2.4],
          [3.48, 2.64],
          [3.55, 4.7],
          [3.33, 4.95],
          [3.33, 5.2],
          [3.97, 5.57],
          [4.03, 8.95],
          [3.43, 9.26],
          [3.43, 9.58],
          [3.72, 9.78],
          [3.74, 12.95],
          [0, 12.95],
        ],
        28,
      ),
    ),
  );
  part('frame-elbow', oval(elbow, mul([3.45, 3.6, 3.45], limbScale)));
  const fore = segment(wrist, elbow, s > 0 ? [0, 0, 1] : [0, 1, 0]);

  part(
    'frame-forearm',
    fore(
      form([
        [-0.4, 2.7, -2.75, 2.75],
        [8, 3.5, -3.45, 3.45],
        [L - 3, 3.75, -3.8, 3.8],
        [L, 3, -3, 3],
      ]),
    ),
  );
  part(
    'guard',
    fore(
      place(
        plates(
          loft([
            [0, -0.3, 4.8, -3.5, 3.5, 1.1],
            [L - 2, -0.7, 5.35, -4.65, 4.65, 1.25],
            [L + 2.7, 0, 4.95, -4.2, 3.3, 1.2],
            [L + 4, 1, 4, -3.4, 0.8],
          ]),
          {
            cuts: [at([0, 0, L - 2], [0, 0.37, 1]), Z(3.33)],
            gap: 0.35,
            bevel: 0.55,
          },
        ),
        { scale: [s, 1, 1] },
      ),
    ),
  );
  part(
    'frame-catch',
    fore(tile([s * 4.84, -0.35, 1.65], [s, 0, -0.042], 2.35, 2.14, 0.12, 0.27)),
  );
  part(
    'clasp',
    fore(tile([s * 5.02, -0.35, 1.65], [s, 0, -0.042], 1.62, 1.4, 0.15, 0.25)),
  );
  part(
    'bracer',
    fore(
      plates(
        loft([
          [-0.2, -2.6, 2.6, -3, 3, 1.35],
          [7, -3.5, 3.5, -3.65, 3.65, 1.85],
          [13, -3.67, 3.67, -3.9, 3.9, 2],
        ]),
        { cuts: [Z(6.75)], gap: 0.4, bevel: 0.48 },
      ),
    ),
  );
  // Curl the fingers against the palm before orienting either fist.
  // In this local frame +Y runs from the wrist through the knuckles.
  const littleFinger: Vec3[] = [];
  const hand: AddPart = (name, m) => {
    let clenched = m;
    if (name === 'hand-thumb-a') {
      clenched = beam(
        [-1.09 * s, 3.72, 2.12],
        [-2.61 * s, 7.33, 2.94],
        [2.42, 2.49],
        [2.33, 2.08],
        0.41,
      );
    } else if (name === 'hand-thumb-b') {
      clenched = beam(
        [-2.78 * s, 6.99, 3.08],
        [-1.55 * s, 9.22, 0.54],
        [2.45, 2.46],
        [2.13, 1.93],
        0.36,
      );
    } else if (name === 'hand-palm') {
      clenched = mapVertices(m, ([x, y, z]) => [
        s * x > 0 ? x * 0.79 : x * 1.31,
        y + Math.max(0, y - 2.3) * 0.53,
        z * 0.97,
      ]);
    } else if (name === 'hand-finger3b') {
      // Tuck the index knuckle under the thumb.
      clenched = mapVertices(m, ([x, y, z]) => [
        x,
        y + 0.14 * (s * x - 1.8),
        z,
      ]);
    } else if (name.startsWith('hand-finger') && name.endsWith('c')) {
      clenched = mapVertices(m, ([x, y, z]) => [
        x * 0.98 + s * (0.17 + Math.max(0, 7.3 - y) * 0.32),
        7.35 + (y - 7.35) * 1.06,
        z * 0.984,
      ]);
    }
    if (name.startsWith('hand-finger0')) {
      // The short outside finger turns into the heel of the palm in one curve.
      littleFinger.push(...clenched.flat());
      if (!name.endsWith('c')) return;
      clenched = hull(littleFinger);
    }
    part(
      name,
      facePart(
        wrist,
        sub(wrist, elbow),
        limbPart(clenched),
        s > 0 ? [0, 0, 1] : [0.67, 0.74, 0],
      ),
    );
  };
  fist(hand, 'hand-', [0, 0, 0], [0, -1, 0], s, s > 0 ? 1.02 : 1.03);
}
