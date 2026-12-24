import type { AddPart } from '../mesh';

import { box, zdrum } from '../shapes';
import { GLASS_BOTTOM, HEAD_CUT, HEAD_FLOOR, HEAD_ROOF, sym } from './layout';

export function head(part: AddPart): void {
  part('neck', zdrum([0, 0, HEAD_CUT + 0.5], 4.4, 3.6, 8));
  // A low, wide driver's cab: sloped screen, flat roof, blunt chin.
  part(
    'cab',
    sym([
      [4.8, -6, HEAD_FLOOR],
      [5, 8, HEAD_FLOOR],
      [7.4, -7, 88.2],
      [7.3, 6.8, 88.2],
      [5, 9.3, 88.2],
      [7.4, -7, 92],
      [7, 5.2, 92.4],
      [5, -8.4, HEAD_ROOF],
      [5, 6.6, HEAD_ROOF],
    ]),
  );
  part(
    'screen-frame',
    sym([
      [5.3, 10, 88],
      [7.75, 7, 88],
      [7.75, 2.6, 88.2],
      [4.9, 8.2, 93],
      [7.35, 5.6, 93],
      [7.75, 2.6, 92.6],
    ]),
  );
  part(
    'screen',
    sym([
      [5.2, 10.6, GLASS_BOTTOM],
      [8.05, 7.1, GLASS_BOTTOM],
      [8.05, 3.4, GLASS_BOTTOM],
      [4.8, 9.1, 92.3],
      [7.8, 6, 92.3],
      [8.05, 3.4, 92.3],
    ]),
  );
  // Carry an off-centre mullion past the forward edge of the wraparound glass.
  part('screen-post', box(-3.85, -2.75, 8.2, 10.95, 88, 92.9, 0.18));
  part('sill', box(-5.6, 5.6, 7.5, 10.8, 87.4, 88.6, 0.28));
  part('roof-lip', box(-5.35, 5.35, 5.8, 9.7, 92.3, HEAD_ROOF, 0.35));
  // Low bustle across the rear of the roof; the roof gun lies before it.
  part(
    'bustle',
    sym([
      [6.4, -5.4, 92.4],
      [5.8, -5.4, 98.8],
      [5.2, -6.6, 99.2],
      [6.4, -11, 90.6],
      [6.2, -11.8, 93.4],
      [5.6, -11.4, 97.4],
      [5.2, -10.8, 98.2],
    ]),
  );
  // One stub aerial, off centre: the highest point.
  part('aerial', box(2.4, 4.6, -10.4, -7.4, 98, 100, 0.4));
}
