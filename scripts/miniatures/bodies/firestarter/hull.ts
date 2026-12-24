/** A stepped wedge around the centre flamer, with two tall side plates
 * and a flat rear firewall. Keep the side seams on the gallery cuts.
 * @spec docs/miniature-weapon-mounts.md */
import { HEAD_DROP, SIDE_CUT_SHARE } from '../galleryCuts';
import { type AddPart } from '../mesh';
import { box, extrude, pairs, slab, turned, xdrum, zdrum } from '../shapes';

export const HALF_WIDTH = 37;
const split = 2 * HALF_WIDTH * SIDE_CUT_SHARE;
const core = split - 0.1;
const flank = split + 0.1;
export const SHOULDER = 21.2;
const glassFloor = 90;
const neck = glassFloor - HEAD_DROP;
const waist = 50;

function cockpit(part: AddPart): void {
  const y = 2;
  part('neck', zdrum([0, y, neck], 5.3, 5.5, 12));
  part(
    'canopy',
    turned(
      [0, y, neck],
      [
        [0, 0.6],
        [5.8, 0.6],
        [7.2, 2.5],
        [7.2, 7.7],
        [6.4, 9.5],
        [4.6, 11.1],
        [2.5, 12],
        [0, 12],
      ],
      16,
    ),
  );
  part(
    'chin',
    slab([
      [neck + 0.45, -4.3, 4.3, 5, 11.6],
      [glassFloor - 0.6, -5.8, 5.8, 4, 11.6],
    ]),
  );
  part(
    'bezel',
    box(-6.9, 6.9, 5, 10.9, glassFloor - 1, glassFloor + 3.5, 0.65),
  );
  part(
    'glass',
    extrude(
      [
        [-5.1, glassFloor],
        [5.1, glassFloor],
        [5.6, glassFloor + 2.4],
        [-5.6, glassFloor + 2.4],
      ],
      10.4,
      11.45,
      0,
    ),
  );
  part(
    'brow',
    slab([
      [glassFloor + 3, -7, 7, 4, 11.7],
      [glassFloor + 4.6, -6, 6, 3, 10.5],
    ]),
  );
  part(
    'crest',
    slab(
      [
        [94, -1.2, 1.2, -4, 9],
        [98.5, -1.2, 1.2, -1, 5],
      ],
      0.45,
    ),
  );
  part('mast-foot', box(4.6, 7.1, -3.6, 0.5, 90, 95, 0.6));
  part(
    'aerial',
    slab(
      [
        [93, 4.9, 6.7, -3, -1],
        [100, 5.1, 6.5, -8, -6.5],
      ],
      0.35,
    ),
  );
}

export function hull(part: AddPart): void {
  part(
    'pelvis',
    slab(
      [
        [38, -5, 5, -5, 5],
        [42, -9, 9, -7, 7],
        [waist - 3, -9, 9, -7, 8],
        [waist - 2, -7, 7, -6, 7],
      ],
      1.8,
    ),
  );
  part(
    'belt',
    extrude(
      [
        [-4, 40],
        [4, 40],
        [6, 45],
        [5, 47],
        [-5, 47],
        [-6, 45],
      ],
      4,
      9.5,
    ),
  );
  part(
    'turntable',
    turned(
      [0, 0, waist],
      [
        [0, -3],
        [8.7, -3],
        [9.7, -2],
        [9.7, -0.6],
        [8.3, -0.6],
        [8.3, 0.7],
        [10, 0.7],
        [10, 2.4],
        [9, 3.2],
        [0, 3.2],
      ],
      16,
    ),
  );
  part(
    'core',
    slab(
      [
        [waist + 2, -9, 9, -9, 9],
        [57, -core, core, -12, 12],
        [74, -core, core, -12, 12],
        [neck - 1, -9, 9, -8, 7],
      ],
      1.7,
    ),
  );
  part(
    'breastplate',
    slab(
      [
        [55, -6, 6, 5, 12.8],
        [59, -9, 9, 6, 15],
        [73, -9, 9, 6, 15],
        [82, -6.6, 6.6, 3, 10],
      ],
      1.4,
    ),
  );
  part(
    'sternum',
    extrude(
      [
        [-5.6, 60],
        [5.6, 60],
        [7.2, 63],
        [7.2, 69],
        [5, 72],
        [-5, 72],
        [-7.2, 69],
        [-7.2, 63],
      ],
      13,
      16,
    ),
  );
  part('firewall', box(-7.8, 7.8, -15, -9, 55, 78, 1.3));
  part('rear-port', box(-5.1, 5.1, -16.5, -14, 58, 67, 0.85));
  const pair = pairs(part);
  pair('bulkhead', box(core - 1, flank + 1, -8, 8, 56, 81, 0.5));
  pair(
    'flank',
    slab(
      [
        [54, flank, 18, -8, 10],
        [58, flank, SHOULDER, -11, 11],
        [78, flank, SHOULDER, -11, 11],
        [84, flank, SHOULDER - 1, -9, 8],
      ],
      1.35,
    ),
  );
  pair('cheek', box(flank, SHOULDER, 7, 13, 55, 81, 1));
  pair('flank-pad', box(flank, SHOULDER, 11.5, 14.1, 58, 67, 0.9));
  pair('deck', box(flank, SHOULDER, -8, 9, 81, 85, 0.8));
  pair(
    'exhaust',
    slab([
      [56, flank, 19, -13, -6],
      [61, flank, 20, -16, -7],
      [77, flank, 20, -16, -7],
      [81, flank, 19, -11, -6],
    ]),
  );
  for (const z of [69, 73, 77]) {
    part('radiator-' + z, box(-6, 6, -16.4, -13, z - 1.1, z + 1.1, 0.4));
  }
  pair('transfer', xdrum([SHOULDER, 0, 74], 6.6, 5, 1, 12));
  cockpit(part);
}
