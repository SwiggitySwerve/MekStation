/**
 * A made-up Cyclops print for tests: plain shells standing where the build
 * looks for the artist's, with our own sizes, and a small flat plate wherever
 * it looks for a face.
 */
import type { Mesh, Vec3 } from '../bodies/mesh';

import { armFrame, BODY_HINTS, LEG_HINTS } from '../bodies/cyclops/survey';
import { mapVertices, unit } from '../bodies/mesh';
import { box, facePart, mirrorX } from '../bodies/shapes';
import { asDownload, gridBox } from './bodyShapes.test-support';

/** The made-up forearm's axes, from the faces it looks out and down with. */
export const ARM = armFrame(unit([0.9, 0, 0.42]), unit([0.4, -0.4, -0.82]));
/** Where the made-up muzzle's housing ends, along the forearm. */
export const PORT = -1.25;
/** The forearm's outer face, out along its axes. */
const FLANK = 57.2;
/** In forearm axes: a box with a muzzle proud of its outer face, at the front.
 * 30 squares a side give the 10,000 triangles that mark an arm. */
export const rightArm = (): Mesh =>
  mapVertices(
    mapVertices(
      gridBox([48, -30, 35.4], [FLANK, PORT, 44], () => 30),
      ([s, f, u]) => {
        const muzzle = s === FLANK && f === PORT && u > 38 && u < 41;
        if (!muzzle) return [s, f, u];
        return [59, u > 39 && u < 40 ? 0.5 : f, u];
      },
    ),
    ARM.fromArm,
  );

/** The same forearm with no sculpted muzzle. */
export const bareArm = (): Mesh =>
  mapVertices(
    gridBox([48, -30, 35.4], [FLANK, PORT, 44], () => 30),
    ARM.fromArm,
  );

/** A plate whose front face passes through `near` and looks `toward`. */
export const plateAt = (near: Vec3, toward: Vec3, wide = 4): Mesh =>
  facePart(
    near,
    toward,
    box(-wide / 2, wide / 2, -0.5, 0, -wide / 2, wide / 2, 0),
  );

/** Where the two plates that carry a side pod's inner and outer bevels stand,
 * clear enough of the middle to leave room for the rack's pocket. */
const WIDE: Partial<Record<keyof typeof BODY_HINTS, Vec3>> = {
  sideOuter: [18.8, 13, 70],
  sideInner: [9.3, 13, 70],
};

const bodyFaces = Object.entries(BODY_HINTS).map(
  ([name, { toward, near }]): [string, Mesh] => [
    `${name} face`,
    plateAt(WIDE[name as keyof typeof BODY_HINTS] ?? [...near], [...toward]),
  ],
);

/** The leg faces a plate stands for. The left leg's shin front leans as its
 * column does. */
const LEAN = 20;
const radians = (LEAN * Math.PI) / 180;
const legFaces = (['right', 'left'] as const).flatMap((side) =>
  (['outer', 'shinFront', 'shield', 'instep'] as const).map(
    (name): [string, Mesh] => {
      const { toward, near } = LEG_HINTS[side][name];
      const leaning: Vec3 = [0, Math.cos(radians), -Math.sin(radians)];
      const plate = plateAt(
        [near[0], near[1], near[2]],
        side === 'left' && name === 'shinFront'
          ? leaning
          : [toward[0], toward[1], toward[2]],
      );
      return [`${side} ${name} face`, side === 'left' ? mirrorX(plate) : plate];
    },
  ),
);

/** A round leg from the ground to z 58: its axis passes (x, y) at height 24
 * and leans forward, with level ends. */
export function column(
  x: number,
  y: number,
  lean: number,
  radius = 4,
  sides = 64,
): Mesh {
  const angle = (lean * Math.PI) / 180;
  const at = (i: number, z: number): Vec3 => {
    const turn = (2 * Math.PI * i) / sides;
    return [
      x + radius * Math.cos(turn),
      y +
        (z - 24) * Math.tan(angle) +
        (radius * Math.sin(turn)) / Math.cos(angle),
      z,
    ];
  };
  const middle = (z: number): Vec3 => [x, y + (z - 24) * Math.tan(angle), z];
  return Array.from({ length: sides }, (_, i): Mesh => {
    const [a, b, c, d] = [at(i, 0), at(i + 1, 0), at(i + 1, 58), at(i, 58)];
    return [
      [a, b, c],
      [a, c, d],
      [middle(0), b, a],
      [middle(58), d, c],
    ];
  }).flat();
}

/** A joint ball's stand-in: a small cube with the triangles of a round one. */
const ball = (x: number, y: number, z: number): Mesh =>
  gridBox([x - 4, y - 4, z - 4], [x + 4, y + 4, z + 4], () => 10);

/** A plate that faces out of the forearm, square to its axes. */
const armPlate = (s: number, f: number, u: number): Mesh =>
  facePart(
    ARM.fromArm([s, f, u]),
    ARM.out,
    box(-2, 2, -0.5, 0, -2, 2, 0),
    ARM.fromArm([0, 0, 1]),
  );

/** The sculpted weapons' stand-ins: a gun standing out of the right pod and
 * the floors of a launcher's tubes, sunk behind the left one. */
export const sculptedGun = (z = 66, y = 0): Mesh =>
  box(12.5, 15.5, 19 + y, 24 + y, z - 2.5, z + 2.5, 0);
export const sculptedLauncher = (z = 69.5, y = 0): Mesh =>
  box(-15.5, -12.5, 14.5 + y, 15 + y, z - 6, z + 6, 0);

const SHELLS: Record<string, Mesh> = {
  gun: sculptedGun(),
  launcher: sculptedLauncher(),
  armR: rightArm(),
  armL: mirrorX(rightArm()),
  // The front face of the laser's housing, and its mirror: the print is
  // centred by its outline, so the two sides must reach equally far.
  housing: ((plate: Mesh): Mesh => [...plate, ...mirrorX(plate)])(
    armPlate(60.2, PORT - 2.02, 39.5),
  ),
  torso: box(-22, 22, -40, 40, 60, 100),
  head: box(-8.5, 8.5, -6, 9, 82, 97),
  legR: column(14.5, 2, 0),
  legL: mirrorX(column(14.5, -8, LEAN)),
  pelvis: box(-9, 9, -6, 6, 44, 62),
  shoulderBall: ball(20, 0, 76),
  hipBall: ball(8, 2, 50),
  ...Object.fromEntries([...bodyFaces, ...legFaces]),
};

/** The made-up print, with shells replaced or, given undefined, left out. */
export const madeUpPrint = (
  changes: Record<string, Mesh | undefined> = {},
): Mesh =>
  asDownload(
    Object.values({ ...SHELLS, ...changes }).flatMap((mesh) => mesh ?? []),
    '-y',
  );
