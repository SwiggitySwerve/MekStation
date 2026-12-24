import type { AddPart, Vec3 } from '../mesh';

import { bevelled, planesOf } from '../plates';
import { loft, neg, sym, tile, vent, X, Y, Z } from '../sculpt';
import { beam, box, pairs, zdrum } from '../shapes';
import { hull } from '../solids';
import { armour } from './kit';

/** Upright fin along the middle, its front edge framing a tall slot. */
function crest(part: AddPart): void {
  const fin = planesOf(
    sym([
      [2.35, 5.9, 93],
      [1.85, 5.1, 99.3],
      [1.45, 4.3, 100],
      [1.5, -0.8, 100],
      [1.8, -3.6, 97.8],
      [2.3, -5.5, 92.6],
    ]),
  );
  const piece = (name: string, cuts: Parameters<typeof bevelled>[0]): void =>
    part('crest-' + name, bevelled([...fin, ...cuts], 0.24));
  piece('rear', [Y(0.85)]);
  piece('body', [neg(Y(1.1)), Y(4.35)]);
  piece('post-right', [neg(Y(4)), neg(X(1))]);
  piece('post-left', [neg(Y(4)), X(-1)]);
  piece('lintel', [neg(Y(4)), neg(Z(98.5)), X(1.2), neg(X(-1.2))]);
  part('crest-sill', box(-1.3, 1.3, 3.8, 5.6, 93.4, 95, 0.25));
}

/** Crested legionary helmet: a peaked cap over a T-shaped window. */
export function helmet(add: AddPart): void {
  const part: AddPart = (name, m) => add('hd-' + name, m);
  const both = pairs(part);
  // The neck stays on the body when the head is lost.
  add('ct-frame-neck', zdrum([0, 1.5, 80], 4.3, 5, 16));
  part('frame-collar', zdrum([0, 0.6, 82.2], 5.2, 1.5, 24));
  part(
    'skull',
    armour(
      loft([
        [82.2, -3.9, 3.9, -3.4, 5, 1.2],
        [84, -4.7, 4.7, -4.4, 6.2, 1.2],
        [92.4, -4.8, 4.8, -4.4, 6.2, 1.2],
      ]),
    ),
  );
  part(
    'glass',
    hull(
      sym([
        [4.35, 7.35, 90.8],
        [4.35, 7.35, 88.7],
        [3.6, 7.75, 87],
        [1.3, 7.95, 86.9],
        [1.3, 7.95, 84.6],
        [4.35, 4, 90.8],
        [1.3, 4, 84.6],
      ]),
    ),
  );
  // Straight cheek plates leave the middle of the window open to the chin.
  both(
    'cheek',
    armour([
      [1.35, 8.95, 87],
      [4, 8.55, 87],
      [5.4, 5.4, 87.4],
      [5.4, 1.2, 87.4],
      [1.35, 4.4, 87],
      [1.35, 8.95, 83.3],
      [4.05, 8.5, 83.3],
      [5.4, 5.2, 83.7],
      [5.4, 1.2, 84.2],
      [1.5, 7.5, 81.2],
      [3.5, 7.2, 81.2],
      [4.4, 4, 81.7],
      [1.5, 3.4, 81.6],
    ]),
  );
  both(
    'temple',
    armour([
      [4.55, 7.4, 91],
      [4.55, 7.2, 88.6],
      [4.1, 7.9, 86.8],
      [5.5, 5.4, 91.4],
      [5.45, 5.3, 86.8],
      [5.5, 1, 92],
      [5.45, 1, 86.8],
      [4.3, 1, 92],
      [4.3, 1, 86.8],
    ]),
  );
  both(
    'sill',
    beam([1.4, 8.3, 87.2], [4, 7.9, 87.2], [0.75, 0.6], [0.75, 0.6]),
  );
  part(
    'chin',
    armour(
      loft([
        [82, -1.2, 1.2, 4, 8.1, 0.3],
        [85, -1.2, 1.2, 4, 8.35, 0.3],
      ]),
    ),
  );
  part('chin-block', box(-1, 1, 6, 8.9, 81.5, 83.1, 0.3));
  part(
    'cap',
    armour(
      sym([
        [4.2, 10.8, 89.6],
        [4.4, 10.6, 91.7],
        [5.95, 6.4, 90.9],
        [5.85, 5.8, 92.6],
        [3.4, 4, 94],
        [3.6, 0, 94.3],
        [6.25, 0.6, 92.5],
        [6.25, 0.6, 91.2],
      ]),
    ),
  );
  part(
    'hood',
    armour(
      sym([
        [6.25, 2.2, 92.4],
        [6.25, 2, 91],
        [3.6, 1, 94.3],
        [3.7, -2.6, 94.3],
        [6.45, -4.6, 91.6],
        [4.2, -5.8, 92.7],
        [6.3, -6.2, 88.8],
        [6.1, -1.4, 85.6],
        [6.1, -4.4, 85.6],
        [4.4, -1.4, 85.6],
        [4.4, -5.2, 85.6],
      ]),
    ),
  );
  both('clip', box(1.5, 2.4, 10.2, 11.05, 90.4, 92, 0.18));
  part('hatch', tile([0, 7.7, 92.75], [0, 0.42, 1], 2, 1.6, 0.35, 0.2));
  const slats: [Vec3, Vec3] = [
    [3, -6, 89.9],
    [0.12, -1, 0.02],
  ];
  both('frame-vent', tile(...slats, 3, 1.7, 0.1, 0.2));
  both('vent', vent(...slats, 2.6, 1.6, 3));
  part('pod', box(-1.25, 1.25, -7, -3, 86, 91.4, 0.5));
  crest(part);
}
