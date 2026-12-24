import { add, mul, unit, type AddPart, type Mesh, type Vec3 } from '../mesh';
import { alongLine } from '../plates';
import { at, fist, loft, neg, X, Y, Z } from '../sculpt';
import { ball, facePart, mx, xdrum, type Side } from '../shapes';
import { lathe, place } from '../solids';
import { armour } from './armour';

export function arm(addPart: AddPart, s: Side): void {
  const part: AddPart = (name, m) => addPart((s > 0 ? 'ra-' : 'la-') + name, m);
  const side = mx(s);
  const shoulder: Vec3 = side([21.9, 1.7, 76.7]);
  const elbow = add(
    shoulder,
    mul(unit(s > 0 ? [5.3, 3.3, -15.8] : [-2.35, -7.4, -14.5]), 16.55),
  );
  const wrist = add(
    elbow,
    mul(unit(s > 0 ? [-0.45, 16, -0.6] : [-2.33, 10.0, -13.1]), 16.35),
  );
  const cap = loft([
    [-5.2, -5.05, 4.36, -5.25, 6.4, 1.65],
    [-2.8, -5.9, 6.28, -6.65, 7.1, 1.55],
    [0.15, -5.9, 6.27, -6.55, 7.1, 1.55],
    [6.12, -5.6, 1.23, -5.77, 6.2, 1.12],
  ]);
  const hood = (mesh: Mesh) =>
    place(mesh, { at: shoulder, rot: [-8, s * 4, 0] });
  part(
    'shoulder',
    hood(
      armour(cap.map(side), {
        keep: [Y(5.83)],
        cuts: [at([s * 3, 0, 2], [s, 0, 0.83])],
      }),
    ),
  );
  // A short folded return under the top face with two upright relief cuts.
  part(
    'return',
    hood(
      armour(cap.map(side), {
        keep: [neg(Y(5.56))],
        cuts: [X(-s * 1.8), X(0.53 * s)],
        depth: 0.29,
        bevel: 0.16,
      }),
    ),
  );
  part(
    'shoulder-edge',
    hood(
      armour(
        loft([
          [-1.92, 3.93, 6.51, -5.96, 5.97, 0.87],
          [0.14, 4.32, 6.47, -6.05, 5.96, 0.78],
          [5.99, 0.14, 1.86, -5.36, 5.61, 0.54],
        ]).map(side),
        { cuts: [Y(3.47)] },
      ),
    ),
  );
  part('frame-swivel', xdrum([s * 21.33, 2.13, 71.21], 4.23, 6.79, s));
  part(
    'skirt',
    place(
      armour(
        loft([
          [-9.35, 3.6, 6.24, -5.7, 0.35, 0.55],
          [-3, 3.7, 5.94, -6.4, 3.2, 0.55],
          [-0.4, 3.6, 4.85, -5.8, 3.5, 0.55],
        ]).map(side),
      ),
      { at: shoulder, rot: [-5, s * -9, 0] },
    ),
  );
  const upper = alongLine(elbow, shoulder);
  part(
    'upper',
    upper(
      armour(
        loft([
          [0.6, -3.34, 3.34, -3.7, 3.7, 1.3],
          [5.2, -3.8, 3.8, -4.12, 4.12, 0.87],
          [12, -3.97, 3.97, -4.39, 4.39, 1.11],
          [15, -3.65, 3.65, -4, 4, 1.45],
        ]),
        { cuts: [Z(4.4), Z(10.68)] },
      ),
    ),
  );
  part('frame-elbow', ball(elbow, 3.9));
  part(
    'elbow-hub',
    facePart(
      [s * 29.27, elbow[1], elbow[2]],
      side([1, 0, 0]),
      lathe(
        [
          [0, -2.84],
          [2.64, -2.84],
          [2.64, 0.64],
          [2.36, 0.91],
          [1.88, 0.91],
          [1.74, 0.65],
          [0, 0.65],
        ],
        16,
      ),
    ),
  );
  part(
    'clasp',
    upper(
      armour(
        loft([
          [4.1, -2.85, 2.85, 3.6, 4.33, 0.24],
          [5.21, -3.14, 3.14, 3.68, 4.62, 0.3],
          [7.3, -2.78, 2.78, 3.65, 4.61, 0.31],
        ]),
      ),
    ),
  );

  // Both outer armour faces are vertical. The two arms differ in their
  // pitch and reach, but each presents a broad flat along the forearm.
  const lower = alongLine(
    [s * 26.1, wrist[1], wrist[2]],
    [s * 26.1, elbow[1], elbow[2]],
    [0, 0, 1],
  );
  // Level the raised arm's roof in world space above the thumb.
  const roof = (z: number, top: number) =>
    s > 0 ? 5.59 + (z * (wrist[2] - elbow[2])) / (wrist[1] - elbow[1]) : top;
  const gauntlet = loft([
    [-0.46, -3.98, 4.11, -4.14, 4.87, 0.88],
    [2.3, -4.45, 5.27, -4.75, roof(2.3, 5.13), 1.02],
    [13.96, -4.98, 5.27, -5.12, roof(13.96, 5.61), 1.06],
    [16.42, -4.35, 4.84, -4.37, 4.42, 0.96],
    [18.14, -3.36, 4.46, -3.33, 0.87, 0.94],
  ]).map(side);
  part(
    'gauntlet',
    lower(
      armour(gauntlet, {
        cuts: [X(2.98 * s), Z(2.87), at([0, 0, 13.53], [0, 0.21, 1])],
      }),
    ),
  );
  part(
    'wrist-lip',
    lower(
      armour(
        loft([
          [-0.45, 2.62, 4.72, -3.21, 4.42, 0.57],
          [1.86, 3, 5.42, -4.01, 4.44, 0.62],
          [2.52, 3, 5.33, -3.69, 4.36, 0.53],
        ]).map(side),
      ),
    ),
  );
  // The raised grip hangs a little low in its cuff, clear of the barrel.
  const drop: Vec3 = [0, 0, s > 0 ? -0.85 : 0];
  fist(part, 'frame-hand-', add(wrist, drop), add(elbow, drop), s, 1.095);
}
