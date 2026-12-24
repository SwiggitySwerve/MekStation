import type { AddPart, Vec3 } from '../mesh';

import { at, loft, sym, tile, X, Z } from '../sculpt';
import { box, facePart, mx, ring, xdrum, type Side } from '../shapes';
import { place } from '../solids';
import { armour, onSide, panel, pin } from './kit';

/** Leaning rib beside the centre boxes and the wider wing outside it. */
function breast(add: AddPart, s: Side): void {
  const prefix = s > 0 ? 'rt-' : 'lt-';
  const side = onSide(s);
  const part: AddPart = (name, m) => add(prefix + name, side(m));
  part(
    'rib',
    armour([
      [8.3, 4.6, 85.6],
      [12, 4, 85.4],
      [7.6, 10, 72.4],
      [13.1, 9.3, 74.5],
      [7.6, 6.6, 68.8],
      [12.6, 5.6, 70.6],
      [8.3, -3, 85.6],
      [12, -3, 85.4],
      [7.6, -3, 68.8],
      [12.6, -3, 70.6],
    ]),
  );
  part(
    'frame-rib-slot',
    tile([10.2, 8.1, 77.6], [0, 1, 0.42], 0.8, 2.4, 0.14, 0.2),
  );
  part(
    'wing',
    armour(
      [
        [12.3, 3, 84.9],
        [16.4, 2.4, 83.9],
        [13.3, 8.2, 74.9],
        [17.1, 6.8, 77.2],
        [12.8, 4.6, 70.9],
        [16.2, 3.3, 72.8],
        [12.3, -3.6, 84.9],
        [16.4, -3.6, 83.9],
        [12.8, -3.6, 70.9],
        [16.2, -3.6, 72.8],
      ],
      { cuts: [at([14, 0, 79.4], [-0.3, 0, 1])] },
    ),
  );
  // Strap over the shoulder with a hexagonal lug hole.
  part(
    'strap',
    armour(
      loft([
        [83, 5.6, 9.4, -4.6, 5, 0.6],
        [87.4, 6.2, 9.2, -4.2, 2.6, 0.6],
      ]),
    ),
  );
  const lug: [Vec3, Vec3] = [
    [7.7, 3.7, 86],
    [0, 1, 0.55],
  ];
  part('frame-lug', tile(...lug, 1.3, 1.7, 0.16, 0.4));
  part('frame-socket', xdrum([17, -1.8, 80.8], 4.1, 5, 1, 24));
  part(
    'flank',
    armour(
      [
        [5.6, 6.4, 70.6],
        [11.6, 4.4, 71.4],
        [5.4, 5, 63.1],
        [8.2, 3.2, 63.1],
        [11.6, -5.4, 71.4],
        [8.2, -4.8, 63.1],
        [5.6, -5.6, 70.6],
        [5.4, -5, 63.1],
      ],
      { cuts: [at([8, 0, 67.6], [0.42, -0.35, 1])] },
    ),
  );
  const slits: Vec3 = [1, 0.12, -0.42];
  part('flank-vent', tile([10.2, 0, 68.2], slits, 5.4, 4, 0.7, 0.4));
  for (const y of [-1.5, 0, 1.5])
    part(
      `frame-slit-${y < 0 ? 'rear' : y ? 'front' : 'mid'}`,
      tile([10.2, y, 68.6], slits, 0.5, 2, 0.78, 0.15),
    );
}

/** Lens panel right of the centre line: ring, small lamp and grille. */
function laserPanel(part: AddPart): void {
  part('ct-panel', box(0.1, 7.7, 4, 9.9, 66.4, 79.8, 0.5));
  part(
    'ct-panel-plate',
    panel(
      [3.95, 9.9, 75.3],
      [0, 1, 0],
      [
        [-3.3, -2.4],
        [-3.3, 2.9],
        [-2.2, 4],
        [2.2, 4],
        [3.3, 2.9],
        [3.3, -2.4],
        [1.8, -3.9],
        [-1.8, -3.9],
      ],
      0.55,
    ),
  );
  const lens: Vec3 = [4.35, 10.4, 75.3];
  part('ct-ring', place(ring(1.15, 1.85, 0.42, 0.14, 24), { at: lens }));
  part('ct-frame-lens', pin([4.35, 10.35, 75.3], [0, 1, 0], 1.2, 0.18));
  part('ct-frame-key', box(4.05, 4.65, 10, 10.6, 71.9, 73.6, 0.15));
  // The lamp sits in the corner nearest the launcher.
  part('ct-frame-lamp', pin([1.75, 10.4, 78.1], [0, 1, 0], 0.55, 0.3));
  part('ct-frame-grille', box(1.4, 6.5, 9, 9.98, 67.3, 70.6, 0.2));
  for (let i = 0; i < 4; i++)
    part(
      `ct-slat-${i}`,
      box(1.7 + i * 1.25, 2.35 + i * 1.25, 9, 10.35, 67.4, 70.5, 0.15),
    );
}

/** Flat launcher plate left of the centre line, in three closed panels. */
function launcherBay(part: AddPart): void {
  part('lt-bay', box(-8.5, -0.2, 4, 10.5, 65.4, 80.6, 0.5));
  part(
    'lt-bay-plate',
    armour(
      loft([
        [66, -8.05, -0.65, 9, 11.1, 0.25],
        [80, -8.05, -0.65, 9, 11.1, 0.25],
      ]),
      { cuts: [Z(68.6), Z(77.4)], bevel: 0.22 },
    ),
  );
  for (const [i, [x, z]] of [
    [-7.3, 67.3],
    [-1.4, 67.3],
    [-7.3, 78.7],
    [-1.4, 78.7],
  ].entries())
    part(`lt-bay-bolt-${i}`, pin([x, 11.05, z], [0, 1, 0], 0.4, 0.22));
}

export function chest(part: AddPart): void {
  part(
    'ct-core',
    armour(
      loft([
        [68.4, -8.4, 8.4, -5, 6.2, 1],
        [81, -8.4, 8.4, -5.5, 6.4, 1],
        [84.2, -7.2, 7.2, -5, 4.6, 1],
      ]),
    ),
  );
  part(
    'ct-gorget',
    armour(
      sym([
        [5.6, 6.8, 79.4],
        [4.8, 7.6, 81.2],
        [3.2, 7.7, 82.4],
        [5.6, 3, 83.4],
        [5.6, 3, 79.4],
        [3.2, 4, 83.4],
      ]),
      { cuts: [X(1.6), X(-1.6)] },
    ),
  );
  for (const s of [1, -1] as const) breast(part, s);
  laserPanel(part);
  launcherBay(part);
  part(
    'ct-frame-waist',
    armour(
      loft([
        [60, -6, 6, -4.6, 4.6, 1.4],
        [70.5, -8, 8, -6, 5.8, 1.4],
      ]),
    ),
  );
  part(
    'ct-apron',
    armour(
      sym([
        [6.4, 8, 70],
        [4.7, 7.4, 63.1],
        [6.4, 3, 70],
        [4.7, 3, 63.1],
      ]),
      {
        cuts: [
          at([3.9, 0, 66], [1, 0, -0.24]),
          at([-3.9, 0, 66], [-1, 0, -0.24]),
        ],
      },
    ),
  );
  part(
    'ct-apron-hatch',
    panel(
      [0, 7.52, 65],
      [0, 1, -0.09],
      [
        [-2.1, -1.5],
        [-1.8, 1.3],
        [1.8, 1.3],
        [2.1, -1.5],
      ],
      0.45,
    ),
  );
  for (const s of [1, -1] as const) {
    const p = mx(s);
    part(
      'ct-frame-notch' + (s > 0 ? '-right' : '-left'),
      facePart(
        p([1.7, 7.85, 68]),
        [0, 1, -0.09],
        box(-1, 1, -0.5, 0.12, -0.8, 0.8, 0.3),
      ),
    );
    part(
      'ct-clasp' + (s > 0 ? '-right' : '-left'),
      facePart(
        p([3.9, 7.5, 65.4]),
        [0, 1, -0.09],
        box(-0.6, 0.6, -0.5, 0.5, -0.8, 0.8, 0.2),
      ),
    );
  }
}
