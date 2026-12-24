import type { AddPart } from '../mesh';

import { loft, sym, tile, vent } from '../sculpt';
import { box, pairs, xdrum, zdrum } from '../shapes';
import { place } from '../solids';
import { rump } from './back';
import { armour, panel } from './kit';

export function hips(part: AddPart): void {
  const both = pairs(part);
  part('ct-frame-turn', zdrum([0, 0, 61], 6, 5, 20));
  part(
    'ct-belt',
    armour(
      sym([
        [5.3, 7.8, 62.5],
        [8.9, 3.4, 62.9],
        [5.6, 8.9, 57.4],
        [9, 4.2, 57.6],
        [5, 7.2, 55.4],
        [7.6, 3, 55.4],
        [8.9, -4.2, 62.9],
        [8.8, -4.2, 57.4],
        [5, -7, 62.5],
        [5, -7, 56],
        [7.4, -3.4, 55.4],
      ]),
    ),
  );
  part(
    'ct-belt-bar',
    panel(
      [0, 8.6, 58.2],
      [0, 1, 0.22],
      [
        [-2.7, -1.3],
        [-2.7, 0.9],
        [2.7, 0.9],
        [2.7, -1.3],
      ],
      0.5,
    ),
  );
  both(
    'ct-belt-clip',
    tile([3.7, 7.95, 61.6], [0, 1, 0.22], 1, 1.8, 0.4, 0.25),
  );
  both(
    'ct-belt-side',
    tile([8.95, -0.4, 60.2], [1, 0, 0], 4.6, 2.8, 0.35, 0.4),
  );
  part(
    'ct-pelvis',
    armour(
      loft([
        [43.8, -5.6, 5.6, -4.4, 5.2, 1],
        [46.6, -6.6, 6.6, -5.8, 6.2, 1],
        [57, -6.6, 6.6, -5.8, 6, 1],
      ]),
    ),
  );
  part(
    'ct-hatch',
    panel(
      [0, 6.1, 52.6],
      [0, 1, 0],
      [
        [-3, -3.4],
        [-3, 3.6],
        [3, 3.6],
        [3, -3.4],
      ],
      1.1,
    ),
  );
  both(
    'ct-frame-louvre',
    tile([4.5, 6.05, 54.4], [0, 1, 0], 2.2, 2, 0.2, 0.25),
  );
  both('ct-louvre', vent([4.5, 6.05, 54.4], [0, 1, 0], 1.8, 1.9, 3));
  both(
    'ct-pad',
    armour(
      loft([
        [47.2, 3, 6, 4.6, 7.8, 0.6],
        [48.6, 2.7, 6.6, 4.6, 8.8, 0.8],
        [51.8, 2.7, 6.6, 4.6, 8.8, 0.8],
        [52.8, 3, 6.2, 4.6, 8, 0.6],
      ]),
    ),
  );
  part('ct-frame-lip', box(-2.9, 2.9, 5, 7.5, 48.2, 49.4, 0.2));
  both('ct-crotch', box(3.2, 6.4, 3, 7, 44, 47, 0.5));
  part('ct-frame-lock', box(-3.3, 3.3, 3, 6.2, 44.6, 47, 0.25));
  for (let i = 0; i < 5; i++)
    part(
      `ct-lock-${i}`,
      box(-2.9 + i * 1.25, -2.1 + i * 1.25, 4, 6.55, 44.8, 46.8, 0.15),
    );
  both('ct-frame-hip', xdrum([8.4, 0, 50.4], 5, 7, 1, 28));
  // Cogs around the hip ring show in the gap beside the thigh.
  for (let i = 0; i < 12; i++)
    both(
      `ct-frame-cog-${i}`,
      place(box(7, 8.5, -0.65, 0.65, 4.2, 5.5, 0.2), {
        at: [0, 0, 50.4],
        rot: [i * 30 + 15, 0, 0],
      }),
    );
  rump(part);
}
