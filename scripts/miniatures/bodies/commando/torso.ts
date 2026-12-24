import type { AddPart } from '../mesh';

import { box, side, slab, sx, zdrum, type Side } from '../shapes';
import {
  CENTRE_EDGE,
  SIDE_EDGE,
  SIDE_OUT,
  TORSO_TOP,
  WAIST,
  doors,
  sym,
} from './layout';

/** Side torso slab: one tall flat front, a flat roof, a flat floor. */
const ST = {
  face: 8.6,
  rear: -9.6,
  z0: 60.7,
  z1: 86.5,
  stepFace: -9.3,
  stepTop: 94.4,
};
const ST_MID = (ST.z0 + ST.z1) / 2;
/** Chest launcher block. */
const CT = {
  half: 5.75,
  face: 13.2,
  z0: 63.6,
  z1: 80.2,
  rear: -8.6,
  upper: 75.8,
  lower: 68.2,
};
const CT_BACK = CT.rear - 1;
export function centreTorso(part: AddPart): void {
  part(
    'chest',
    sym([
      [CENTRE_EDGE, 5.8, 82.4],
      [CENTRE_EDGE, 5.8, 66],
      [CENTRE_EDGE, -7.4, 82.6],
      [CENTRE_EDGE, -7.4, 66],
      [8.2, 7.6, 81.6],
      [8.2, 7.6, 67],
      [7, CT.rear, 82],
      [7, CT.rear, 67],
      [8, 5, TORSO_TOP],
      [8, -6.4, TORSO_TOP],
      [5.6, 5, 62.6],
      [5.6, -5.6, 62.6],
    ]),
  );
  // The launcher box: it stands well out of the chest and fills it.
  part(
    'launcher-box',
    sym([
      [CT.half, CT.face - 0.7, CT.z1],
      [CT.half, CT.face - 0.7, CT.z0],
      [CT.half + 1.2, CT.face - 1.5, CT.z1 + 1.2],
      [CT.half + 1.2, CT.face - 1.5, CT.z0 - 1],
      [CT.half + 1.2, 5, 83.2],
      [CT.half + 1.2, 5, 62.4],
      [CT.half, 8.6, 83.2],
    ]),
  );
  // Keep the joint strips on the flanks, clear of the launcher doors.
  for (const s of [1, -1] as Side[])
    part(`launcher-joint${s}`, box(...sx(s, 5, 7.4), 7.9, 9.9, 64, 80.4, 0.2));
  doors(
    part,
    'chest-hatch',
    [-CT.half, CT.half],
    CT.face,
    CT.z0,
    (CT.upper + CT.lower) / 2,
    CT.z1,
  );
  part('collar', zdrum([0, 0, TORSO_TOP - 0.4], 5.9, 0.8, 8));
  part(
    'spine',
    slab(
      [
        [WAIST + 1.6, -4.6, 4.6, -4.8, 4.8],
        [64, -6, 6, -5.8, 6],
      ],
      1.6,
    ),
  );
  for (const z of [66.4, 82.1])
    part(
      'radiator-lip-' + z,
      box(-4.8, 4.8, CT_BACK - 0.6, CT.rear + 2, z - 0.68, z + 0.68, 0.24),
    );
  part('back-panel', box(-5.6, 5.6, CT_BACK, CT.rear + 1, 69, 81, 0.6));
}

export function sideTorso(part: AddPart, s: Side): void {
  const sec = s > 0 ? 'rt' : 'lt';
  const [i, o] = [SIDE_EDGE, SIDE_OUT];
  // A tall narrow slab; its rear lower edge is cut away above the hips.
  part(
    sec + '-slab',
    side(s, [
      [i, ST.face - 1, ST.z0],
      [o, ST.face - 1, ST.z0],
      [i, ST.face - 1, ST.z1],
      [o, ST.face - 1, ST.z1],
      [i, ST.rear + 0.55, ST.z1],
      [o - 0.6, ST.rear + 0.55, ST.z1],
      [i, ST.rear + 0.55, 69],
      [o - 0.6, ST.rear + 0.55, 69],
      [i, -5, ST.z0],
      [o, -5, ST.z0],
    ]),
  );
  doors(
    part,
    sec + '-hatch',
    sx(s, i + 0.01, o - 0.01),
    ST.face,
    ST.z0,
    ST_MID,
    ST.z1,
  );
  // The connector crosses the side cut inside the two bulkheads.
  part(
    sec + '-peg',
    box(...sx(s, CENTRE_EDGE - 1.4, i + 1.4), -6.6, 5.4, 67, 82, 0.45),
  );
  part(
    sec + '-rear-door',
    box(...sx(s, i + 0.5, o - 1), ST.rear, ST.rear + 1.2, 69.2, 78.5, 0.32),
  );
  // Step along the rear of the roof: exhaust housing, and a wall behind the guns.
  part(
    sec + '-step',
    side(s, [
      [i + 0.4, ST.stepFace, ST.z1 - 0.8],
      [o - 0.4, ST.stepFace, ST.z1 - 0.8],
      [i + 0.4, ST.stepFace, ST.stepTop - 1],
      [o - 0.4, ST.stepFace, ST.stepTop - 1],
      [i + 1, ST.stepFace - 1, ST.stepTop],
      [o - 1.2, ST.stepFace - 1, ST.stepTop],
      [i + 1, -14, ST.stepTop - 1.4],
      [o - 1.2, -14, ST.stepTop - 1.4],
      [i + 0.4, -14.6, 88],
      [o - 0.8, -14.6, 88],
      [i + 0.4, ST.stepFace + 1, 79],
      [o - 0.8, ST.stepFace + 1, 79],
    ]),
  );
  for (const [k, z] of [88.8, 91.8].entries())
    part(
      `${sec}-vent${k}`,
      box(...sx(s, i + 2, o - 2.6), -15.2, -13.6, z - 0.8, z + 0.8, 0.2),
    );
}
