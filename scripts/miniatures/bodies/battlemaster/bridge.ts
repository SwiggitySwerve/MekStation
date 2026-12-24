/** A forward-raked wheelhouse with five panes under one projecting eave. */
import type { AddPart, Vec3 } from '../mesh';

import { box, pairs, slab, zdrum } from '../shapes';
import { hull } from '../solids';
import { GLASS_BASE, HEAD_CUT, NECK_Y } from './layout';

export function bridge(part: AddPart): void {
  const pair = pairs(part);
  const sill = 85.2;
  const top = 95;
  const floor = HEAD_CUT + 0.4;
  const roof = top + 2.4;
  const aft = -8;
  const wall = (z: number) => 8.6 + ((z - sill) * 2.8) / (top - sill);
  part('neck', zdrum([0, NECK_Y, floor - 1], 5.8, 4));
  part(
    'wheelhouse',
    hull(
      [-1, 1].flatMap((s): Vec3[] => [
        [7.8 * s, aft + 0.6, floor],
        [10.8 * s, aft, floor + 0.8],
        [10.8 * s, aft, top],
        [7.2 * s, 6, floor],
        [11 * s, wall(sill) - 5.6, sill],
        [11 * s, wall(top) - 5.6, top],
        [7.4 * s, wall(sill), sill],
        [7.4 * s, wall(top), top],
      ]),
    ),
  );
  // The panes and their corner posts follow the same rake as the cab.
  const band = [GLASS_BASE, 93.4];
  const pane = (x0: number, x1: number) =>
    hull(
      band.flatMap((z) =>
        [x0, x1].flatMap((x): Vec3[] => [
          [x, wall(z) - 0.8, z],
          [x, wall(z) + 0.55, z],
        ]),
      ),
    );
  part('centre-pane', pane(-1.85, 1.85));
  pair('outboard-pane', pane(2.85, 6.5));
  pair(
    'quarter-light',
    hull(
      band.flatMap((z): Vec3[] => [
        [7.9, wall(z) - 1.6, z],
        [10.2, wall(z) - 5.2, z],
        [8.35, wall(z) - 0.55, z],
        [10.9, wall(z) - 4.5, z],
      ]),
    ),
  );
  pair('access-cover', box(10.4, 11.9, -5.6, 0.6, 86, 92.8, 0.6));
  part(
    'overhanging-roof',
    hull(
      [-1, 1].flatMap((s): Vec3[] => [
        ...[top - 0.4, roof - 1.4].flatMap((z): Vec3[] => [
          [12.6 * s, aft - 0.8, z],
          [12.6 * s, 6.2, z],
          [8.6 * s, 13.4, z],
        ]),
        [10.8 * s, aft + 0.6, roof],
        [10.8 * s, 5.4, roof],
        [7.4 * s, 11.6, roof],
      ]),
    ),
  );
  // The front wall of the hatch backs the optional roof gun.
  part(
    'hatch',
    slab(
      [
        [roof - 0.5, -5.4, 5.4, -6.6, 0],
        [99.4, -5.4, 5.4, -6.6, 0],
        [100, -4.6, 4.6, -5.8, -0.6],
      ],
      1.2,
    ),
  );
  part('periscope', box(7.4, 9.8, -3, 1, roof - 0.5, 99.4, 0.45));
}
