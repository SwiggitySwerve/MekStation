/**
 * Pauldrons, upper arms and heavy gauntlets with a laser socket in each.
 */
import { lerp, type AddPart, type Mesh, type Vec3 } from '../mesh';
import { beam, collar, eachSide, mx, side, type Side } from '../shapes';
import { hull } from '../solids';
import { HALF_WIDTH, JOINTS } from './layout';

/** A V-shaped band from rows of [x, y, top z, bottom z]. */
const band = (
  s: Side,
  rows: ReadonlyArray<readonly [number, number, number, number]>,
): Mesh =>
  side(s, [
    ...rows.map(([x, y, top]): Vec3 => [x, y, top]),
    ...rows.map(([x, y, , bottom]): Vec3 => [x, y, bottom]),
  ]);

/** A faceted pauldron with a pointed lower edge. It laps the chest, and the
 * left one sits lower to clear the gun. */
function pauldron(s: Side, tag: string, part: AddPart): void {
  const top = s > 0 ? 91.4 : 88.6;
  const outline = [
    [17.2, 83],
    [20.4, top - 1],
    [25, top],
    [30.2, top - 6],
    [30.2, 76.4],
    [26.4, 72],
    [20.8, 75.4],
    [17.2, 77.6],
  ];
  const depth = [
    [-7, 1.4],
    [-5.4, 0],
    [5.6, 0],
    [7.4, 1.6],
  ];
  part(
    'pauldron' + tag,
    hull(
      outline.flatMap(([x, z]) =>
        depth.map(
          ([y, inset]): Vec3 => [
            s * (x > 24 ? x - inset * 0.5 : x),
            y,
            z > 82 ? z - inset : z + inset * 0.6,
          ],
        ),
      ),
    ),
  );
  part(
    'pauldron-chevron' + tag,
    band(s, [
      [29, -4.6, 83.6, 80.6],
      [HALF_WIDTH, -3.8, 82.6, 79.8],
      [29, 0, 79, 76],
      [HALF_WIDTH, 0, 78.4, 75.8],
      [29, 4.8, 83.6, 80.6],
      [HALF_WIDTH, 4, 82.6, 79.8],
    ]),
  );
  part(
    'pauldron-face' + tag,
    side(s, [
      [20.6, 6, 85.6],
      [27.6, 6, 84],
      [27.6, 6, 78],
      [24, 6, 75.4],
      [20.6, 6, 78.4],
      [21.4, 8.4, 84.4],
      [26.6, 8.4, 83],
      [26.6, 8.4, 78.6],
      [24, 8.4, 76.8],
      [21.4, 8.4, 79],
    ]),
  );
}

/** A heavy gauntlet with the laser socket in its front face. The stock laser
 * is not sculpted: a gun in one collar would make the gallery fit that seat to
 * it, so the two arms would draw different guns. */
function forearm(s: Side, tag: string, part: AddPart): void {
  const front = [
    [21.6, 57],
    [21.6, 63],
    [23.4, 65],
    [28.8, 65],
    [30.8, 62.6],
    [30.8, 57.4],
    [28.4, 54.8],
    [23.4, 54.8],
  ];
  const rear = [
    [22.6, 58],
    [22.6, 63],
    [28.6, 63.4],
    [29.4, 57.4],
    [23.6, 56],
  ];
  /** The gauntlet's front face, where the collar sits. */
  const face = 10;
  part(
    'forearm' + tag,
    hull([
      ...front.flatMap(([x, z]): Vec3[] => [
        [s * x, face, z],
        [s * x, 0.4, z],
      ]),
      ...rear.map(([x, z]): Vec3 => [s * x, -5, z]),
    ]),
  );
  part(
    'forearm-blade' + tag,
    band(s, [
      [30.2, -2, 62.6, 60],
      [HALF_WIDTH, -1.4, 62, 59.8],
      [30.2, 4.4, 58, 55.8],
      [HALF_WIDTH, 4.4, 57.8, 56],
      [30.2, 10.6, 62.6, 60],
      [HALF_WIDTH, 10, 62, 59.8],
    ]),
  );
  part(
    'forearm-crest' + tag,
    side(s, [
      [23.6, 1.6, 64.4],
      [28.4, 1.6, 64.4],
      [23.6, 9.4, 64.4],
      [28.4, 9.4, 64.4],
      [24.6, 2.6, 66.2],
      [27.4, 2.6, 66.2],
      [24.6, 7.6, 66.2],
      [27.4, 7.6, 66.2],
    ]),
  );
  part('laser-collar' + tag, collar(26 * s, face, 60.2, 3.7, 2.75, 1.3));
}

export function arms(part: AddPart): void {
  eachSide((s, tag) => {
    pauldron(s, tag, part);
    const shoulder = mx(s)(JOINTS.shoulder);
    const elbow = mx(s)(JOINTS.elbow);
    part(
      'upper-arm' + tag,
      beam(
        lerp(shoulder, elbow, 0.2),
        lerp(shoulder, elbow, 0.9),
        [8.2, 8.4],
        [7.2, 7.6],
        1.8,
      ),
    );
    part(
      'elbow-guard' + tag,
      side(s, [
        [22.6, -5.6, 68.4],
        [28.4, -5.6, 68.4],
        [25.4, -7.4, 65.4],
        [22.6, -3, 63],
        [28.4, -3, 63],
        [22.6, -3, 68.8],
        [28.4, -3, 68.8],
      ]),
    );
    forearm(s, tag, part);
  });
}
