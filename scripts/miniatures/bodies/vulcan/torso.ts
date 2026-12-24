import { type AddPart } from '../mesh';
import {
  sx,
  zdrum,
  collar,
  gun,
  vents,
  turned,
  slab,
  box,
  beam,
} from '../shapes';
import { socket } from './parts';

export function torso(part: AddPart): void {
  part(
    'pelvis',
    slab([
      [48.8, -3.4, 3.4, -3.8, 4.6],
      [53, -6, 6, -5.6, 6.4],
      [58.6, -5, 5, -5, 5.6],
    ]),
  );
  part(
    'codpiece',
    slab([
      [49.2, -1.8, 1.8, 3.6, 6.4],
      [53.5, -3.2, 3.2, 5, 8],
      [57.5, -2.6, 2.6, 4.4, 7],
    ]),
  );
  part(
    'tail-plate',
    slab([
      [50, -2.4, 2.4, -6.4, -3.6],
      [54, -3.6, 3.6, -7.4, -4.6],
      [57.6, -2.8, 2.8, -6.2, -3.8],
    ]),
  );
  part('waist-core', zdrum([0, 0, 61], 3.8, 8, 24));
  for (const s of [1, -1] as const) {
    part(
      'hip-skirt' + s,
      slab(
        [
          [50.4, ...sx(s, 10.6, 12.8), -2.6, 4.4],
          [55.4, ...sx(s, 10.2, 13), -3.6, 5.6],
          [58.8, ...sx(s, 8.4, 10.8), -3, 4.8],
        ],
        0.7,
      ),
    );
    part(
      'hip-guard' + s,
      slab(
        [
          [57, ...sx(s, 4.2, 10.2), -2.6, 4.6],
          [59, ...sx(s, 4.2, 9), -2, 4],
        ],
        0.5,
      ),
    );
  }
  part('waist-ring-lower', zdrum([0, 0, 59.3], 5.7, 2.6, 24));
  part('waist-ring-upper', zdrum([0, 0, 62.5], 6.5, 2.4, 24));
  for (const a of [-60, -20, 20, 60]) {
    const r = (a * Math.PI) / 180;
    part(
      'waist-lug' + a,
      box(
        6.2 * Math.sin(r) - 0.8,
        6.2 * Math.sin(r) + 0.8,
        6.2 * Math.cos(r) - 0.9,
        6.2 * Math.cos(r) + 0.6,
        61.6,
        63.4,
        0.3,
      ),
    );
  }

  part(
    'abdomen',
    slab([
      [63, -4.8, 4.8, -5, 5.2],
      [68.5, -6.8, 6.8, -6, 6.4],
    ]),
  );
  part('abdomen-rib-low', box(-4.2, 4.2, 4.4, 6.8, 63.8, 65.4, 0.5));
  part('abdomen-rib-high', box(-5, 5, 5, 7.6, 66, 67.6, 0.5));
  part(
    'chest-core',
    slab(
      [
        [67, -8.45, 8.45, -6.6, 7],
        [74, -8.45, 8.45, -8, 8.8],
        [81.2, -8.45, 8.45, -7.4, 7.2],
      ],
      0.6,
    ),
  );
  // ribs and posts between the core and each side torso: losing a side leaves them standing round a recess
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'right' : 'left';
    for (const z of [68.2, 72.4, 76.6])
      part(
        'bulkhead-rib' + z + '-' + side,
        box(...sx(s, 8.05, 12.3), -4.4, 4.4, z, z + 1.5, 0.4),
      );
    part(
      'bulkhead-cap-' + side,
      box(...sx(s, 8.05, 12.3), -5.2, 5.4, 79.2, 80.7, 0.4),
    );
    for (const [k, z0, z1] of [
      ['low', 68, 74.7],
      ['high', 75.3, 80.3],
    ] as const) {
      part(
        'bulkhead-post-front-' + k + '-' + side,
        box(...sx(s, 8.05, 12.2), 3.8, 6.2, z0, z1, 0.5),
      );
      part(
        'bulkhead-post-back-' + k + '-' + side,
        box(...sx(s, 8.05, 12.2), -5.4, -3.6, z0, z1, 0.5),
      );
    }
  }
  part(
    'glacis',
    slab([
      [68.6, -3.6, 3.6, 6.8, 9],
      [73, -5.6, 5.6, 7.6, 10.4],
      [78.8, -4.6, 4.6, 7, 9.6],
    ]),
  );
  part('glacis-vent', vents([0, 10.3, 73], 7, 5.4, 3));
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'right' : 'left';
    part(
      'torso-' + side,
      slab([
        [66.8, ...sx(s, 11.6, 14), -4.6, 5.6],
        [73.5, ...sx(s, 11.6, 16.6), -6, 7.6],
        [81, ...sx(s, 11.6, 16.2), -5.2, 6.2],
      ]),
    );
    // Broad vertical backing between the chest pod and the bulkhead,
    // reaching below the bottom rib for the lower bank of small weapons.
    part('torso-rail-' + side, box(...sx(s, 9, 13), 2.5, 6.5, 63.5, 81, 0.5));
    part(
      'torso-sill-' + side,
      box(...sx(s, 5, 12), 3, 6.25, 62.25, 67.25, 0.5),
    );
    part(
      'torso-skirt-' + side,
      slab(
        [
          [65.8, ...sx(s, 11.6, 13.6), 4.4, 6.6],
          [69.8, ...sx(s, 11.6, 15.6), 5.2, 8.4],
        ],
        0.5,
      ),
    );
    part(
      'torso-rear-vent-' + side,
      vents([13.9 * s, -5.6, 74], 3.8, 6.4, 4, true),
    );
    part(
      'torso-rear-plate-' + side,
      slab(
        [
          [77.4, ...sx(s, 11.6, 15.4), -6.4, -4.2],
          [80.4, ...sx(s, 11.6, 15), -6.2, -4],
        ],
        0.4,
      ),
    );
  }
  // jump-jet pack and nozzles
  part(
    'jet-pack',
    slab([
      [68.6, -5, 5, -10, -6.6],
      [72, -6.2, 6.2, -10.8, -7],
      [78.6, -5.2, 5.2, -10, -6.6],
    ]),
  );
  part('jet-pack-vent', vents([0, -10.6, 74], 8, 5, 3, true));
  for (const s of [1, -1] as const)
    part(
      'jet-nozzle' + s,
      turned(
        [3 * s, -8.8, 67],
        [
          [0, 0.2],
          [1.4, 0.2],
          [2, -2.2],
          [1.45, -2.2],
          [1, -1],
          [0, -1],
        ],
        16,
      ),
    );
  for (const s of [1, -1] as const)
    part('jet-stem' + s, zdrum([3 * s, -8.8, 68], 1.2, 2.6, 12));

  // Separate guns from the right autocannon mantlet and left laser pod.
  part(
    'rt-mantlet',
    slab(
      [
        [68.8, 11, 17.2, 4, 10.6],
        [70.2, 10.5, 17.8, 4, 11.6],
        [78.4, 10.5, 17.8, 4, 11.6],
        [79.8, 11, 17.2, 4, 10.4],
      ],
      1,
    ),
  );
  part(
    'rt-breech',
    slab(
      [
        [79.2, 12.2, 17.2, 1.8, 7],
        [84.4, 12.8, 16.6, 2.2, 6.4],
      ],
      1,
    ),
  );
  part('rt-feed', beam([14.2, -4.6, 75], [14.2, -2.4, 82], [3.6, 3], [3.6, 3]));
  part('rt-collar', collar(14.2, 11.6, 74.2, 3.7, 2.4, 1.3, 12));
  part('rt-plug', socket([14.2, 11.9, 74.2], 1.9, 1.6));
  part(
    'WEAPON-autocannon',
    gun(14.2, 12.4, 74.2, [
      [0, 0],
      [3.6, 0],
      [3.6, 4],
      [3.3, 4.6],
      [3.3, 11.6],
      [3.6, 11.9],
      [3.6, 15],
      [3.1, 15.4],
      [1.9, 15.4],
      [1.9, 13.2],
      [0, 13.2],
    ]),
  );
  part(
    'lt-pod',
    slab(
      [
        [70, -17, -12.2, 3.6, 9],
        [71.4, -17.6, -11.6, 3.6, 10],
        [76.8, -17.6, -11.6, 3.6, 10],
        [78.4, -17, -12.2, 3.6, 8.6],
      ],
      0.9,
    ),
  );
  part('lt-collar', collar(-14.6, 10, 74.1, 2.9, 1.7, 1.3, 12));
  part('lt-plug', socket([-14.6, 10.3, 74.1], 1.2, 1.6));
  part(
    'WEAPON-laser',
    gun(-14.6, 10.9, 74.1, [
      [0, 0],
      [1.9, 0],
      [1.9, 3],
      [1.35, 3.5],
      [1.35, 7.2],
      [1.8, 7.5],
      [1.8, 9],
      [1.05, 9],
      [1.05, 7.8],
      [0, 7.8],
    ]),
  );
}
