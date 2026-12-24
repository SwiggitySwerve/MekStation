/**
 * The Cyclops CP-10-Z: JamesJuniper's print (CC BY-NC-SA) with armour plating,
 * joints, toes, vents, a framed canopy and a waist ring of our own, rebuilt
 * chest pods and its sculpted weapons rebuilt as separate parts.
 */
import { partList, type IPart, type Mesh } from '../mesh';
import { keepBehind, upright } from '../printCut';
import { pairs } from '../shapes';
import { block, lathe, place } from '../solids';
import { THIGH_TOP } from './layout';
import { arms, flushMuzzles, legs } from './limbs';
import { lensLip } from './outline';
import { SIDES } from './parts';
import { CYCLOPS_PRINT, printShells } from './print';
import { survey, type ISurvey } from './survey';
import { backAndJoints, chest, hullPieces, waist } from './torso';

export { CYCLOPS_PRINT };

/** A domed lens in front of the artist's visor behind a stepped lip, narrow
 * enough to leave the cheeks showing and ending below the brow. */
function head(
  { head: box, body }: ISurvey,
  add: (name: string, mesh: Mesh) => void,
): void {
  const [x, z] = [0, box.mid[2]];
  const visor = body.visor.plane[1];
  const lip = {
    inner: 3.7,
    step: 4.4,
    outer: 5.2,
    y0: visor - 3.7,
    low: visor + 0.9,
    y1: visor + 2.9,
  };
  for (const [name, mesh] of lensLip([x, z], lip)) add(name, mesh);
  add(
    'canopy lens',
    place(
      lathe(
        [
          [0, 0],
          [lip.step, 0],
          [lip.step, 1.4],
          [lip.inner, 1.85],
          [2.9, 2.45],
          [1.6, 2.9],
          [0, 3.05],
        ],
        32,
      ),
      // Its rim, 1.4 up, is level with the lip's outer ring.
      { at: [x, lip.low - 1.4, z] },
    ),
  );
  add(
    'canopy brow',
    place(block(12.4, 4.4, 1.7, 0.55, { top: 0.82 }), {
      at: [0, visor + 1.1, box.hi[2] - 0.1],
    }),
  );
  add(
    'head hatch',
    place(block(6.4, 5.6, 2.4, 0.5, { top: 0.8 }), {
      at: [0, 4.6, box.hi[2] - 1],
    }),
  );
  const cheek = place(block(1.3, 6.4, 5.6, 0.5, { front: 0.75 }), {
    at: [box.hi[0] - 0.6, 6.6, z + 1.5],
  });
  pairs(add, SIDES)('head cheek', cheek);
}

/** The body, from the artist's print as downloaded. */
export function cyclops(print: Mesh): IPart[] {
  const stood = upright(print, '-y');
  const artist = printShells(stood);
  const found = survey(stood, artist);
  const { armR, armL, face } = flushMuzzles(
    artist.armR,
    artist.armL,
    found.arm,
  );
  const { parts, part } = partList();
  hullPieces(artist.torso, part);
  part('head', artist.head);
  part('pelvis', artist.pelvis);
  // The artist's thighs end in uneven ridges; trim them level under the hip
  // covers.
  for (const [name, mesh] of [
    ['leg R', artist.legR],
    ['leg L', artist.legL],
  ] as const)
    part(name, keepBehind(mesh, [0, 0, THIGH_TOP], [0, 0, 1]));
  part('arm R', armR);
  part('arm L', armL);
  chest(found, part);
  backAndJoints(found, part);
  waist(found, part);
  legs(found, part);
  head(found, part);
  arms(found.arm, part, face);
  return parts;
}
