/**
 * The Stinger's jump pack: a squared housing with a hard-edged cowl over two
 * flat cells, in place of the artist's round boosters. The slot between the
 * cells and the step under the cowl are its panel lines. Plain solids: they
 * survive the board model whole.
 */
import { add, mul, type AddPart, type Mesh, type Vec3 } from '../mesh';
import { planeCut, type Cut } from '../printCut';
import { facePart, pairs } from '../shapes';
import { hull } from '../solids';
import { backSlope } from './faces';
import { blindTube, octagon } from './parts';

/** Planes that slice the artist's boosters, and the nozzles under them, flush
 * with the back. The pack covers both, but for a strip of the lower one under
 * its bottom edge. */
export function backTrims(torso: Mesh): readonly Cut[] {
  // The nozzles stand on the slope under the back, on both sides of its spine.
  // This cut runs along the spine, just clear of it.
  const [spine, out] = backSlope(torso, 0, [63, 65]);
  return [planeCut([0, -1, 0], 12.55), [add(spine, mul(out, 0.1)), out]];
}

const CORE = { half: 9.3, rear: -14.9, z: [59.8, 73.2] };
const [BOTTOM, TOP] = CORE.z;
/** The cells stand proud of the core, the cowl of the cells. */
const CELL = {
  from: 0.75,
  half: CORE.half - 0.4,
  rear: CORE.rear - 1.5,
  z: [BOTTOM + 0.4, TOP - 1.1],
};
/** Its upper corners are cut off: square ones stand above the shoulders in the
 * view from the front. */
const COWL = {
  half: CORE.half + 0.5,
  top: CORE.half - 1.9,
  rear: CELL.rear - 0.8,
  z: [TOP - 0.3, TOP + 0.1, TOP + 1.7],
};
const NOZZLES = {
  x: (CELL.from + CELL.half) / 2,
  z: [CELL.z[1] - 3, CELL.z[0] + 3.1],
};

/** A box with a straight rear face, its front buried in the back. */
const slab = (
  [x0, x1]: readonly [number, number],
  rear: number,
  [z0, z1]: readonly number[],
  frontLow: number,
  frontHigh: number,
): Mesh =>
  hull(
    [x0, x1].flatMap((x): Vec3[] => [
      [x, rear, z0],
      [x, rear, z1],
      [x, frontLow, z0],
      [x, frontHigh, z1],
    ]),
  );

export function back(part: AddPart): void {
  const pair = pairs(part);
  part('jump-core', slab([-CORE.half, CORE.half], CORE.rear, CORE.z, -5.5, -8));
  pair('jump-cell', slab([CELL.from, CELL.half], CELL.rear, CELL.z, -10, -12));
  part(
    'jump-cowl',
    hull(
      [COWL.half, COWL.half, COWL.top].flatMap((x, i) =>
        [-x, x].flatMap((side): Vec3[] => [
          [side, COWL.rear, COWL.z[i]],
          [side, -9, COWL.z[i]],
        ]),
      ),
    ),
  );
  const nozzle = blindTube(octagon(2.7), 1.15, 3.9, 1.6);
  for (const [i, end] of ['-upper', '-lower'].entries()) {
    const from: Vec3 = [NOZZLES.x, CELL.rear + 1.8, NOZZLES.z[i]];
    pair('jump-nozzle' + end, facePart(from, [0, -1, 0], nozzle));
  }
}
