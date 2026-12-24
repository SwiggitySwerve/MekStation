/** Wedge prow, two banks of flush shutters and stepped launcher decks. */
import type { AddPart, Vec3 } from '../mesh';

import { box, extrude, pairs, slab, zdrum } from '../shapes';
import { hull } from '../solids';
import { ARM, HEAD_CUT, NECK_Y, PROW, WAIST } from './layout';

const DECK = 81.4;
const BACK = -11;
const FACE = 12.6;

function prow(part: AddPart): void {
  const pair = pairs(part);
  part('bearing', zdrum([0, 0, WAIST + 1.6], 12.4, 3.2, 12));
  const end = (
    z: number,
    edge: number,
    nose: number,
    flat: number,
    back = -10,
  ) =>
    [-1, 1].flatMap((s): Vec3[] => [
      [s * edge, back, z],
      [s * edge, nose - 6, z],
      [s * flat, nose, z],
    ]);
  const full = (z: number) => end(z, PROW, 16, 6);
  part(
    'prow',
    hull([
      ...end(WAIST + 1.8, 10, 10, 4, -8),
      ...full(60),
      ...full(79),
      ...end(81, 13, 12, 6, -8),
    ]),
  );
  // Close the narrow end of the wedge between the side bulkheads.
  part('keel-web', box(-PROW, PROW, -9.4, -5, 54, 62, 0.3));
  part(
    'coaming',
    slab(
      [
        [79, -12, 12, 4, 15],
        [HEAD_CUT - 1, -10, 10, 4, 13.8],
      ],
      2.8,
    ),
  );
  part('neck-collar', zdrum([0, NECK_Y, HEAD_CUT - 2.1], 8.6, 2.4));
  part('centre-shutter', box(-5.9, 5.9, 14, 18, 62.4, 80.2, 0.65));
  part(
    'keel',
    slab(
      [
        [54.6, -3, 3, 8, 11],
        [61, -4.6, 4.6, 11, 17.2],
        [63, -4.6, 4.6, 11, 17.2],
      ],
      0.6,
    ),
  );
  pair(
    'bow-plate',
    hull(
      [61, 78.6].flatMap((z): Vec3[] => [
        [6.6, 14.5, z],
        [6.6, 17.3, z],
        [7.6, 17.1, z],
        [PROW - 0.7, 11.5, z],
        [PROW - 0.7, 9.2, z],
      ]),
    ),
  );
  // Keep the middle of the signals cabinet clear for two rear guns.
  part('signals-chest', box(-7, 7, -16, -9, 59, 75.6, 0.7));
  part(
    'signals-lid',
    slab(
      [
        [75, -6, 6, -14.8, -9],
        [80.4, -5, 5, -11.8, -8],
      ],
      0.55,
    ),
  );
  pair('radiator', box(7.8, PROW - 0.8, -13, -9, 57, 78.4, 0.8));
  for (const z of [61.4, 67.4, 73.4])
    pair(
      'radiator-fin-' + z,
      box(8.6, 13.4, -14.4, -12.4, z - 1.45, z + 1.45, 0.35),
    );
}

function broadsides(part: AddPart): void {
  const pair = pairs(part);
  // One plain wall backs the shoulder. Its whole shell stays inboard by
  // mean triangle centre even where it extends past the automatic arm cut.
  const flank = (top: number, back: number, front: number, inset: number) =>
    extrude(
      [
        [PROW + inset, 52.8],
        [28.8, 52.8],
        [ARM - inset, 59.4],
        [ARM - inset, top],
        [PROW + inset, top],
      ],
      back,
      front,
      0.28,
    );
  pair('bulkhead', flank(DECK - 0.6, BACK, FACE, 0));
  pair('magazine-door', flank(66.7, 8, FACE + 0.5, 0.1));
  pair(
    'lower-flange',
    slab(
      [
        [WAIST + 0.3, PROW + 1, 26.2, -7, 7.4],
        [53.6, PROW + 0.1, 28.6, BACK + 0.4, FACE - 0.4],
      ],
      0.8,
    ),
  );
  // The hood terminates just above the tallest launcher in the top row.
  pair(
    'hood',
    slab(
      [
        [DECK - 1.35, PROW + 0.1, ARM - 0.1, BACK + 0.2, 16.6],
        [DECK, PROW + 0.1, ARM - 0.1, BACK + 0.6, 15.7],
      ],
      0.45,
    ),
  );
  for (const z of [74.4, 77.8])
    pair(
      'exhaust-slat-' + z,
      box(17.8, 27.8, BACK - 1.6, BACK + 0.8, z - 1, z + 1, 0.35),
    );
  pair('rear-sill', box(18.4, 27.4, BACK - 1.2, BACK + 0.8, 55.4, 58.6, 0.45));
}

function launcher(part: AddPart): void {
  // A short magazine leaves the entire shelf from y=3 open. Even the
  // MRM 30 clears the underside of the lid at assault size.
  const top = 96.4;
  const front = 2.75;
  part(
    'launcher-block',
    box(-ARM, -PROW - 0.1, -5.6, front, DECK - 0.6, top - 1, 0.36),
  );
  part(
    'launcher-lid',
    slab(
      [
        [top - 2, -ARM + 0.2, -PROW - 0.2, -6, 7.6],
        [top, -ARM + 0.2, -PROW - 0.2, -5.8, 6.2],
      ],
      0.5,
    ),
  );
  part(
    'feed',
    slab(
      [
        [DECK - 0.8, -27.9, -16.6, BACK - 1, -4],
        [88.6, -27.9, -16.6, BACK, -4],
        [94, -27.9, -16.6, -7.2, -4],
      ],
      0.8,
    ),
  );
}

function array(part: AddPart): void {
  const step = 91.7;
  part('step', box(PROW + 0.1, ARM - 0.1, -10.6, 2, DECK - 0.6, step, 0.6));
  part('array-mount', box(18, 26, -13, -9.6, step - 6, step + 2, 0.6));
  part(
    'array',
    extrude(
      [
        [16, step],
        [27.8, step],
        [27.8, step + 5.7],
        [26, step + 7.5],
        [18, step + 7.5],
        [16, step + 5.5],
      ],
      -13.6,
      -10.4,
      0.5,
    ),
  );
  for (const [i, width] of [9.6, 7.4, 5.2].entries()) {
    const z = step + 0.6 + i * 2.2;
    part('aerial-' + i, box(17.2, 17.2 + width, -11.2, -9.2, z, z + 1.45, 0.3));
  }
}

export function torso(part: AddPart): void {
  prow(part);
  broadsides(part);
  launcher(part);
  array(part);
}
