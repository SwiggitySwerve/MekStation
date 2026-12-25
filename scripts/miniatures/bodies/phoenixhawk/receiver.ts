import type { AddPart, Vec3 } from '../mesh';

import { loft, tile, Y } from '../sculpt';
import { box, facePart } from '../shapes';
import { lathe } from '../solids';
import { armour } from './armour';

/** Centre line, the face the barrel stands on, and the bore height. */
const [CX, FACE, BORE] = [27, 21.07, 67.67];

/** A slim armoured receiver along the raised forearm's roof. Its stock runs
 * down into the armour behind, and a dark collar closes the front. */
export function receiver(part: AddPart): void {
  const across = (half: number): [number, number] => [CX - half, CX + half];
  part(
    'ra-receiver',
    armour(
      loft([
        [65.1, ...across(3.05), 13.7, FACE - 0.4, 0.4],
        [68.7, ...across(3.05), 13.9, FACE - 0.4, 0.4],
        [70.25, ...across(2.35), 14.7, FACE - 0.4, 0.4],
      ]),
      { cuts: [Y(17.9)], bevel: 0.3 },
    ),
  );
  part(
    'ra-stock',
    armour(
      [-1, 1].flatMap((s): Vec3[] => [
        [CX + s * 2.3, 14.4, 65.1],
        [CX + s * 2.3, 14.4, 67.9],
        [CX + s * 1.5, 14.4, 69.15],
        [CX + s * 1.7, 9.35, 65.1],
        [CX + s * 1.7, 9.35, 66.8],
        [CX + s * 1.1, 9.35, 67.5],
      ]),
      { bevel: 0.3 },
    ),
  );
  part(
    'ra-receiver-rail',
    box(CX - 0.72, CX + 0.72, 14.9, 19.9, 69.9, 70.65, 0.2),
  );
  for (const s of [1, -1] as const)
    part(
      'ra-receiver-panel' + (s > 0 ? '-right' : '-left'),
      tile([CX + s * 2.99, 15.9, 67.1], [s, 0, 0], 2.3, 1.35, 0.26, 0.18),
    );
  part(
    'ra-frame-collar',
    facePart(
      [CX, FACE, BORE],
      [0, 1, 0],
      lathe(
        [
          [0, -0.8],
          [2.5, -0.8],
          [2.5, -0.16],
          [2.34, 0],
          [0, 0],
        ],
        8,
      ),
    ),
  );
}
