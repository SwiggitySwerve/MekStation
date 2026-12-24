/** Straighten the twisted upper body. The launcher faces replace the entire
 * printed chest, bores included. A gun can leave either face completely bare. */
import { SIDE_CUT_SHARE } from '../galleryCuts';
import { hand } from '../hand';
import { type AddPart } from '../mesh';
import { beam, box, extrude, pairs, slab, xdrum, zdrum } from '../shapes';
import { place } from '../solids';

const SPAN = 78;
const split = SPAN * SIDE_CUT_SHARE;
const core = split - 0.35;
const inner = split + 0.3;
const outer = 23.2;
const shoulder = 31;
const bearingZ = 78;
const top = 84;
const chest = 16;
const belt = 61;

export function hull(part: AddPart): void {
  const pair = pairs(part);
  part('turntable', zdrum([0, 0, belt - 0.6], 9.5, 5.4, 16));
  part('bearing-lip', zdrum([0, 0, belt + 1.7], 11, 1.8, 16));
  part(
    'spine',
    slab(
      [
        [belt + 1, -9, 9, -8, 9],
        [69, -core, core, -11, 13],
        [top - 2, -core, core, -11, 13],
        [top + 1, -9, 9, -8, 10],
      ],
      2,
    ),
  );
  // The center plate leaves a recessed seam beside each launcher.
  part(
    'sternum',
    extrude(
      [
        [-7, 65],
        [7, 65],
        [9, 69],
        [9, 81],
        [6, top],
        [-6, top],
        [-9, 81],
        [-9, 69],
      ],
      8,
      chest - 1,
      1,
    ),
  );
  // A flared radiator below the two center gun positions.
  part(
    'radiator',
    slab(
      [
        [belt + 1.5, -6, 6, 6, 12],
        [belt + 5, -8, 8, 6, chest],
        [belt + 7, -8, 8, 7, chest],
      ],
      0.7,
    ),
  );
  for (const z of [belt + 3.2, belt + 6])
    part(
      'intake-' + z,
      box(-6.5, 6.5, 11, chest + 1, z - 0.75, z + 0.75, 0.32),
    );
  pair('rib', box(core - 1, inner + 1, -8, 10, 68, 81, 0.8));
  pair(
    'side-hull',
    slab(
      [
        [63, inner, outer - 4, -6, 9],
        [68, inner, outer, -10, 12],
        [top - 2, inner, outer, -10, 12],
        [top, inner, outer - 1, -8, 10],
      ],
      1.4,
    ),
  );
  pair(
    'launcher-seat',
    extrude(
      [
        [inner, 66],
        [inner + 1.5, 64],
        [outer - 2, 64],
        [outer, 66],
        [outer, top - 1],
        [outer - 1, top],
        [inner + 1, top],
        [inner, top - 1],
      ],
      9,
      chest,
      0.55,
    ),
  );
  pair('sill', box(inner + 0.3, outer - 0.3, 9, chest - 0.5, 62.8, 65.2, 0.45));
  pair(
    'rack-lip',
    box(inner + 0.2, outer - 0.2, 5, chest - 0.4, 83, 85.4, 0.45),
  );
  pair(
    'chest-rail',
    slab(
      [
        [67, core - 2, core, 7, 12],
        [70, core - 2.4, core, 7, 15],
        [81, core - 2.4, core, 7, 15],
        [83, core - 2, core, 7, 12],
      ],
      0.45,
    ),
  );
  // Twin jump pack fairings with deeply set exhausts.
  pair(
    'pack',
    slab(
      [
        [64, 2, 10, -13, -6],
        [71, 2, core - 0.5, -17, -6],
        [81, 2, core - 0.5, -17, -6],
        [top, 3, 10, -12, -6],
      ],
      1.2,
    ),
  );
  for (const z of [73, 77, 81])
    pair('louvre-' + z, box(3, core - 1, -18.5, -15, z - 1, z + 1, 0.4));
  pair('nozzle', zdrum([6, -11, 65], 3.6, 5.5, 10));
  pair('shoulder-socket', xdrum([outer - 0.8, 0, bearingZ], 5, 5));
  pair('axle', xdrum([outer + 3.5, 0, bearingZ], 4, 6));
}

export function arms(part: AddPart): void {
  const pair = pairs(part);
  const rim = SPAN / 2;
  const elbow = 63;
  const wrist = 44;
  const gauntlet = shoulder + 1;
  pair('shoulder', xdrum([shoulder, 0, bearingZ], 7.4, 13, 1, 12));
  pair(
    'shoulder-guard',
    slab(
      [
        [bearingZ - 3, shoulder - 5, rim - 1, -7, 7],
        [bearingZ + 5, shoulder - 5, rim, -7, 7],
        [bearingZ + 10, shoulder - 6, rim - 5, -5, 5],
      ],
      1.6,
    ),
  );
  pair('shoulder-hub', xdrum([rim - 1.5, 0, bearingZ], 4.3, 3));
  pair(
    'bicep',
    beam([shoulder, 0, bearingZ], [gauntlet, -4, elbow], [9, 10], [8, 8], 1.4),
  );
  pair('elbow', xdrum([gauntlet, -3, elbow], 4.8, 11, 1, 12));
  pair(
    'gauntlet',
    slab(
      [
        [wrist, gauntlet - 4, gauntlet + 4, 0, 9],
        [wrist + 4, gauntlet - 6, gauntlet + 6, -3, 10],
        [elbow - 2, gauntlet - 6, gauntlet + 6, -7, 10],
        [elbow + 1, gauntlet - 4, gauntlet + 4, -6, 5],
      ],
      1.6,
    ),
  );
  pair(
    'bracer',
    box(gauntlet - 6, gauntlet + 6, 6, 12, wrist + 1, elbow, 0.85),
  );
  pair(
    'bracer-lip',
    box(
      gauntlet - 5.5,
      gauntlet + 5.5,
      7,
      12.8,
      elbow - 1.6,
      elbow + 0.6,
      0.45,
    ),
  );
  pair('cuff', zdrum([gauntlet, 5, wrist + 0.3], 5.2, 2.6));
  pair(
    'vambrace',
    slab(
      [
        [wrist + 2, rim - 3, rim - 1, 1, 9],
        [wrist + 6, rim - 4, rim, -3, 8],
        [elbow - 3, rim - 4, rim, -5, 8],
        [elbow, rim - 3, rim - 1, -3, 5],
      ],
      0.6,
    ),
  );
  pair(
    'pauldron',
    extrude(
      [
        [shoulder - 5, bearingZ - 4],
        [rim - 3, bearingZ - 4],
        [rim - 1, bearingZ + 3],
        [rim - 5, bearingZ + 8],
        [shoulder - 5, bearingZ + 8],
      ],
      4,
      9,
      0.9,
    ),
  );
  hand([0, 0, 0], 1, (name, mesh) =>
    pair(name, place(mesh, { at: [gauntlet, 5, wrist], scale: 1.2 })),
  );
}
