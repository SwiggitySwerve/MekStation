/**
 * A solid belt over the hip housings and a sloped deck up to the waist ring.
 */
import { prism } from '../concave';
import { type AddPart, type Vec3 } from '../mesh';
import { box, eachSide, extrude, side, sx } from '../shapes';
import { hull } from '../solids';
import { WAIST, WAIST_RING_R } from './layout';

/** The underside of the belt, and the top of the hip parts sunk into it. */
const BELT_Z = 56.4;
const HIP_TOP = BELT_Z + 0.05;

/** A chamfered rectangle in plan: [half width, rear y, front y, corner]. */
type Plan = [number, number, number, number];

const plan = (z: number, [w, y0, y1, c]: Plan): Vec3[] =>
  [-1, 1].flatMap((s): Vec3[] => [
    [s * (w - c), y0, z],
    [s * w, y0 + c, z],
    [s * w, y1 - c, z],
    [s * (w - c), y1, z],
  ]);

const ring = (z: number, r: number): Vec3[] =>
  Array.from({ length: 8 }, (_, i) => [
    r * Math.cos(((i + 0.5) * Math.PI) / 4),
    r * Math.sin(((i + 0.5) * Math.PI) / 4),
    z,
  ]);

function belt(part: AddPart): void {
  part('actuator-block', box(-3.6, 3.6, 2, 9.4, 49.4, HIP_TOP, 0.7));
  // One wedge plate, wider and prouder at the top.
  part(
    'actuator-wedge',
    hull(
      [-1, 1].flatMap((s): Vec3[] => [
        [2.2 * s, 9, 50],
        [3.2 * s, 9, 55.8],
        [2.2 * s, 9.9, 50],
        [3.2 * s, 11, 55.8],
      ]),
    ),
  );
  const rim: Plan = [13.8, -9.6, 10.4, 2.4];
  const [w, y0, y1, c] = rim;
  part(
    'belt',
    hull([
      ...plan(BELT_Z, rim),
      ...plan(57.3, rim),
      // The top bevel is the rim drawn in by 0.5.
      ...plan(57.8, [w - 0.5, y0 + 0.5, y1 - 0.5, c - 0.2]),
    ]),
  );
  // The deck is painted as the waist frame (dark grey). It slopes up to the
  // upper waist ring.
  const deck: Plan = [12, -7.8, 8.6, 3];
  part(
    'hip-deck',
    hull([
      ...plan(57.4, deck),
      ...plan(58.3, deck),
      ...ring(WAIST - 0.3, WAIST_RING_R),
    ]),
  );
  part('tail-block', box(-3.8, 3.8, -8.4, -3.6, 50, HIP_TOP, 0.7));
}

export function hips(part: AddPart): void {
  belt(part);
  eachSide((s, tag) => {
    // Short actuator housing over the top of the thigh, with one raised
    // trapezoid plate on its face.
    part(
      'hip-cowl' + tag,
      box(...sx(s, 4.2, 13.2), 3.4, 9.8, 49.6, HIP_TOP, 1.2),
    );
    part(
      'hip-plate' + tag,
      prism(
        [
          [s * 6, 55],
          [s * 11.6, 55],
          [s * 10.8, 51],
          [s * 6.8, 51],
        ],
        9.4,
        10.6,
      ),
    );
    // Side box: flat under the belt, one long bevel, a raised panel outside.
    // Its underside is flat and its outer wall upright.
    const floor = 49.4;
    part(
      'hip-side' + tag,
      side(s, [
        [11, -5, HIP_TOP],
        [11, 5.4, HIP_TOP],
        [14.4, -5, HIP_TOP],
        [14.4, 5.4, HIP_TOP],
        ...[54, 50.8].flatMap((z): Vec3[] => [
          [16.8, -4, z],
          [16.8, 4.4, z],
        ]),
        [15.2, -4.4, floor],
        [15.2, 4.8, floor],
        [11, -4.4, floor],
        [11, 4.8, floor],
      ]),
    );
    part(
      'hip-side-plate' + tag,
      box(...sx(s, 16.2, 17.6), -2.6, 3, 51.2, 53.6, 0.35),
    );
    part(
      'hip-rear' + tag,
      extrude(
        [
          [s * 4.2, HIP_TOP],
          [s * 13, HIP_TOP],
          [s * 12.6, 49.6],
          [s * 4.6, 49.6],
        ],
        -9,
        -4,
        0.4,
      ),
    );
    part(
      'hip-rear-plate' + tag,
      box(...sx(s, 6.2, 11.2), -10, -8.6, 51.2, 54.4, 0.35),
    );
  });
}
