import { type AddPart } from '../mesh';
import { box, extrude, pairs, slab, turned, xdrum, zdrum } from '../shapes';
import { CORE, FLANK, GLASS, NECK, SHOULDER, WAIST } from './layout';

/** A stepped helmet with one unbroken, inset windscreen. The chin is a
 * blank mounting face below the glass, even on a version without a gun. */
function cab(part: AddPart): void {
  const top = GLASS + 2.4;
  const brow = 13;
  part('collar', zdrum([0, 3, NECK - 1.5], 8.6, 2.6, 12));
  part('neck', zdrum([0, 3, NECK], 5.8, 4, 12));
  part(
    'cab',
    slab(
      [
        [NECK + 0.4, -6.6, 6.6, -3, brow - 2],
        [GLASS, -7.5, 7.5, -5, brow - 2],
        [top, -7.5, 7.5, -5, brow - 2],
        [99, -5, 5, -3, 9],
      ],
      2,
    ),
  );
  part(
    'chin',
    slab(
      [
        [NECK + 0.5, -5.6, 5.6, 8, brow],
        [GLASS, -7, 7, 7, brow],
      ],
      1,
    ),
  );
  part(
    'windscreen',
    box(-6.6, 6.6, 9, brow - 0.6, GLASS - 0.5, top + 0.5, 0.55),
  );
  part(
    'roof',
    slab(
      [
        [top, -7.4, 7.4, -4, brow + 0.4],
        [top + 1.5, -7, 7, -3, brow],
        [100, -4, 4, -1, 8],
      ],
      1.7,
    ),
  );
}

/** A broad, low engine pack. The slats sit in from the two exhaust cowls. */
function back(part: AddPart): void {
  const rear = -16;
  part(
    'engine',
    slab(
      [
        [62, -8, 8, rear + 4, -6],
        [68, -11, 11, rear, -6],
        [82, -11, 11, rear, -6],
        [86, -8, 8, rear + 4, -6],
      ],
      2,
    ),
  );
  const pair = pairs(part);
  pair(
    'cowl',
    slab([
      [65, 7, 11, rear, -10],
      [70, 7, 12, rear - 2, -9],
      [83, 7, 12, rear - 2, -9],
      [87, 7, 10, rear + 3, -7],
    ]),
  );
  for (let i = 0; i < 3; i++) {
    const base = 70 + i * 4;
    part(
      'shutter-' + i,
      box(-6, 6, rear - 1.7, rear + 1, base, base + 2.3, 0.45),
    );
  }
}

/** Three stacked pads per flank and a flat roof. The split on each side of
 * the sternum goes through the internal frame, clear of the front armor. */
export function torso(part: AddPart): void {
  part(
    'bearing',
    turned(
      [0, 0, WAIST],
      [
        [0, -3.4],
        [9, -3.4],
        [10, -2.6],
        [10, -1],
        [8.6, -1],
        [8.6, 1],
        [10, 1],
        [10, 3],
        [0, 3],
      ],
      16,
    ),
  );
  const edge = CORE - 0.1;
  part(
    'hull',
    slab(
      [
        [WAIST + 2, -9, 9, -8, 8],
        [66, -edge, edge, -11, 10],
        [83, -edge, edge, -11, 10],
        [NECK - 1, -9, 9, -8, 8],
      ],
      2,
    ),
  );
  part(
    'sternum',
    extrude(
      [
        [-10, 75],
        [-11.5, 83],
        [-8, 86],
        [8, 86],
        [11.5, 83],
        [10, 75],
        [6, 71],
        [-6, 71],
      ],
      7,
      14,
      1.3,
    ),
  );
  part(
    'plastron',
    extrude(
      [
        [-8.5, 71],
        [8.5, 71],
        [6, 60],
        [-6, 60],
      ],
      6,
      12.5,
      1,
    ),
  );
  const pair = pairs(part);
  const inner = CORE + 0.1;
  const outer = FLANK - 0.1;
  const deck = 90;
  const face = 12;
  pair(
    'frame',
    slab(
      [
        [WAIST + 3, edge - 5, inner + 3, -5, 6],
        [66, edge - 5, inner + 3, -9, 8],
        [85, edge - 5, inner + 3, -9, 8],
        [NECK - 1, edge - 5, inner + 3, -6, 5],
      ],
      1,
    ),
  );
  pair(
    'breast-rail',
    extrude(
      [
        [0.7, 82.5],
        [11, 82.5],
        [8, 85.4],
        [0.7, 85.4],
      ],
      12,
      15.6,
      0.55,
    ),
  );
  pair(
    'abdominal-rib',
    extrude(
      [
        [6.3, 61],
        [9.5, 69.8],
        [11.5, 69.8],
        [9.5, 61],
      ],
      6,
      11.6,
      0.45,
    ),
  );
  pair(
    'flank',
    slab(
      [
        [WAIST + 3, inner, outer - 3, -7, 8],
        [66, inner, outer, -11, 9],
        [deck - 4, inner, outer, -11, 9],
        [deck, inner, outer, -9, 7],
      ],
      1,
    ),
  );
  pair('chest-upper', box(inner, outer, 5, face, 78, deck - 1, 0.8));
  pair('chest-middle', box(inner, outer, 5, face + 1, 67.8, 77.6, 0.75));
  pair(
    'chest-lower',
    extrude(
      [
        [inner, 67.4],
        [outer, 67.4],
        [outer, 61],
        [outer - 2, 58.5],
        [inner, 58.5],
      ],
      4,
      face - 0.5,
      0.7,
    ),
  );
  pair('radiator', box(inner + 1, outer - 1, -13, -8, 68, 85, 1.2));
  for (const z of [72, 77, 82])
    pair(
      'intake-' + z,
      box(inner + 1.8, outer - 1.8, -14.4, -12, z - 1.2, z + 1.2, 0.45),
    );
  pair('shoulder-bearing', xdrum([outer - 1.4, 0, SHOULDER], 7.5, 4.6, 1, 10));
  back(part);
  cab(part);
}
