import type { AddPart } from '../mesh';

import { box, collar, slab, turned, zdrum } from '../shapes';
import { DECK, NECK } from './layout';

/** A tank driver's plate. Only the octagonal neck crosses the head cut.
 * The periscope on the other end of the roof marks the left edge of the
 * glass for the gallery, which centres that cut on the glazed area. */
export function cab(part: AddPart): void {
  const { y, r, cut } = NECK;
  const floor = cut + 0.4,
    roof = floor + 10.4,
    face = 13;
  part('neck-bearing', zdrum([0, y, DECK + 1.2], r + 2.1, 3.6, 12));
  part(
    'neck',
    turned(
      [0, y, cut],
      [
        [0, -3],
        [r, -3],
        [r, 1.4],
        [0, 1.4],
      ],
    ),
  );
  part(
    'cab',
    slab(
      [
        [floor, -7, 7, -4.5, 10],
        [floor + 1.6, -10.6, 10.6, -6, face],
        [roof - 1.8, -10.6, 10.6, -6, face],
        [roof, -8.4, 8.4, -5, 6.5],
      ],
      0.8,
    ),
  );
  const glass = 8.75,
    bottom = cut + 4;
  part(
    'visor-frame',
    box(
      -0.8,
      glass + 1,
      face - 1,
      face + 0.7,
      bottom - 1.1,
      bottom + 3.5,
      0.32,
    ),
  );
  part(
    'visor',
    box(0.2, glass, face + 0.2, face + 1.1, bottom, bottom + 2.4, 0.16),
  );
  part(
    'visor-hood',
    box(-1, 10.1, face - 2, face + 1.9, bottom + 3.1, bottom + 4.7, 0.37),
  );
  part('scope', box(-glass - 0.5, -5.1, -2, 5, roof - 1.4, roof + 1.8, 0.43));
  part(
    'scope-glass',
    box(-glass, -5.8, 4.4, 5.45, roof + 0.2, roof + 1.2, 0.12),
  );
  part('rear-hatch', box(-6, 6, -6.94, -5, floor + 2, roof - 2.6, 0.55));
  const x = -5.42,
    z = bottom + 1.5;
  part('bow-socket', collar(x, face, z, 3.2, 2.14, 0.85));
  // The gallery protects the full span between the two windows from
  // stripping. The bow laser therefore fits this socket at assembly time.
}
