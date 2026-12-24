/** Keep the cast dome under a new segmented brim. A single band of glass
 * sits between the brow and the chin, inside the dark canopy seal. */
import { HEAD_DROP } from '../galleryCuts';
import { bounds } from '../measure';
import { mapVertices, type AddPart, type Mesh } from '../mesh';
import { box, slab, turned, zdrum } from '../shapes';
import { middleOf } from '../stinger/faces';

const glass = 91;
const brow = glass + 2.4;
const cut = glass - HEAD_DROP;
const housing = cut + 0.25;

export function head(dome: Mesh, part: AddPart): void {
  const [x, y] = middleOf(dome);
  const { lo, size } = bounds(dome);
  part('neck-flange', zdrum([0, 0, cut - 2], 8.1, 2.9, 12));
  part('neck', zdrum([0, 0, cut - 0.3], 5.7, 4.4, 12));
  const crown = mapVertices(dome, ([u, v, z]) => [
    u - x,
    v - y,
    housing + ((100 - housing) * (z - lo[2])) / size[2],
  ]);
  part('dome', crown);
  // The print carries a thin antenna stalk at the right rear. Enclose its
  // entire tip in a short receiver and sink the housing into the brim.
  const tip = crown
    .flat()
    .filter(([u, v, z]) => u > 0 && v < 0 && z > brow && Math.hypot(u, v) > 11);
  if (tip.length) {
    const outer = Math.max(...tip.map((p) => p[0])) + 0.7;
    const back = Math.min(...tip.map((p) => p[1])) - 0.6;
    part('receiver', box(4, outer, back, -3, brow + 0.4, 99.6, 0.65));
  }
  part(
    'brim',
    turned(
      [0, 0, brow],
      [
        [0, 0],
        [11.7, 0],
        [11.7, 1.3],
        [9.5, 3.5],
        [0, 3.5],
      ],
      12,
    ),
  );
  part(
    'chin',
    slab(
      [
        [housing, -6, 6, 1, 11],
        [glass - 0.1, -8.5, 8.5, 1, 11],
      ],
      1.4,
    ),
  );
  part('glass', box(-9.3, 9.3, 4, 11.5, glass - 0.5, brow + 0.5, 0.45));
  part(
    'visor-hood',
    slab(
      [
        [brow + 0.1, -9, 9, 4, 12.6],
        [brow + 1.4, -8.5, 8.5, 4, 12.6],
        [brow + 3, -6, 6, 4, 9],
      ],
      1.1,
    ),
  );
}
