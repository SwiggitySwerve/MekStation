import type { AddPart, Mesh, Vec3 } from '../mesh';

import { plates, sym, tile } from '../sculpt';
import { beam } from '../shapes';
import { hull } from '../solids';

const RAD = Math.PI / 180;
/** The canopy is a bent barrel: its section turns about this line across the
 * body, from the nose (0 degrees) up and back to the crown (90). */
const AXIS: Vec3 = [0, 3, 73.2];
const REACH: [number, number] = [15.8, 14.2];

/** Half the width of the glass at each angle: a narrow nose, a full middle. */
const halfWidth = (e: number): number =>
  4.95 -
  0.35 * Math.max(0, (24 - e) / 24) -
  1.5 * Math.max(0, (4 - e) / 16) ** 2 -
  0.5 * Math.max(0, (e - 62) / 28);

/** One arch of the barrel, `k` proud of the glass, its foot `sill` of the way
 * out from the axis. */
function arch(e: number, k: number, sill: number): Vec3[] {
  const c = Math.cos(e * RAD);
  const s = Math.sin(e * RAD);
  // The nose tucks in under the front rib.
  const tuck = 1 - 0.11 * Math.max(0, (6 - e) / 16) ** 2;
  return Array.from({ length: 17 }, (_, i): Vec3 => {
    const t = (i / 16) * Math.PI;
    const x = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.8;
    const r = sill + (1 - sill) * Math.sin(t) ** 0.75;
    return [
      x * (halfWidth(e) + k),
      AXIS[1] + (REACH[0] * tuck * r + k) * c,
      AXIS[2] + (REACH[1] * tuck * r + k) * s,
    ];
  });
}

const barrel = (a: number, b: number, k: number, sill: number): Mesh => {
  const n = Math.max(1, Math.round((b - a) / 5));
  return hull(
    Array.from({ length: n + 1 }, (_, i) =>
      arch(a + ((b - a) * i) / n, k, sill),
    ).flat(),
  );
};

export function head(part: AddPart): void {
  part('hd-glass-nose', barrel(-10, 19, 0, 0.45));
  part('hd-glass-middle', barrel(19, 53, 0, 0.45));
  part('hd-glass-crown', barrel(53, 87, 0, 0.45));
  part('hd-rim-nose', barrel(-13, -9, 0.4, 0.4));
  part('hd-rib-front', barrel(17.5, 20.5, 0.35, 0.42));
  part('hd-rib-rear', barrel(51.5, 54.5, 0.35, 0.42));
  part('hd-rim-crown', barrel(85, 92, 0.5, 0.4));
  // The shell the glass sits in: a sill along each side, a chin below it.
  part(
    'hd-sill',
    plates(
      sym([
        [5.9, 3, 84.5],
        [6.2, 9, 78],
        [5.4, 13.6, 72],
        [4.2, 16.2, 68],
        [6.4, -2, 84.5],
        [7.2, -2, 66],
        [5, 12, 65],
      ]),
      { bevel: 0.4 },
    ),
  );
  part(
    'hd-chin',
    plates(
      sym([
        [3.5, 18.2, 70.8],
        [3.9, 19.2, 65.6],
        [4.2, 12, 72.4],
        [4.4, 12, 65],
        [3.4, 14, 72.2],
      ]),
      { bevel: 0.4 },
    ),
  );
  // Sensor housing on the crown, its window in the front wall.
  part(
    'hd-sensor',
    plates(
      sym([
        [2.9, 3.1, 86.4],
        [1.35, 1.7, 92.6],
        [1.6, -3.5, 92.9],
        [3.7, -10, 86.4],
        [2.6, -9.5, 89.5],
        [3.4, 3.1, 84],
        [4, -10, 84],
      ]),
      { bevel: 0.45 },
    ),
  );
  part(
    'hd-frame-sensor',
    tile([0, 2.45, 89.1], [0, 0.975, 0.22], 2.2, 3.4, 0.2, 0.3),
  );
  part('hd-sensor-box', tile([0, 18.9, 69], [0, 1, 0.1], 2.6, 2.4, 0.5, 0.35));
  part('hd-frame-lens', tile([0.4, 19.35, 69.1], [0, 1, 0.1], 1, 1, 0.2, 0.2));
  // Clamps that hold the canopy down along the sill.
  for (const s of [1, -1])
    for (const [i, [x, y, z]] of [
      [5.7, 12.6, 74],
      [6.05, 8.6, 78.6],
    ].entries())
      part(
        `hd-clamp-${s > 0 ? 'right' : 'left'}-${i + 1}`,
        tile([s * x, y, z], [s, 0.1, 0.1], 1.5, 1.9, 0.35, 0.25),
      );
  for (const s of [1, -1])
    part(
      s > 0 ? 'hd-frame-aerial-right' : 'hd-frame-aerial-left',
      beam([s * 3, -8, 85], [s * 4.3, -10.5, 99.97], [1, 1], [0.8, 0.8], 0.25),
    );
}
