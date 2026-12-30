import { mapVertices, type AddPart, type Mesh } from '../mesh';
import { bevelled, inset, planesOf } from '../plates';
import { at, loft, plates, tile, vent } from '../sculpt';
import { beam, eachSide, mirrorX, turned, ring } from '../shapes';
import { hull, lathe, place } from '../solids';
import { form, shell } from './forms';
import { band } from './jets';
import { web } from './web';

// Lower the paired arches about their shoulder roots. Keep the inset tiles,
// central bed and tips on the same rake as the surfaces that support them.
const fin = (mesh: Mesh): Mesh =>
  mapVertices(mesh, ([x, y, z]) => [
    x,
    -7 + (y + 7) * 0.84,
    77.6 + (z - 77.6) * 0.68,
  ]);

export function trunk(part: AddPart, base: AddPart): void {
  base(
    'ct-frame-waist',
    turned(
      [0, 0, 52.5],
      [
        [0, 0],
        [5.3, 0],
        [5.3, 2.12],
        [5.9, 2.32],
        [5.9, 2.76],
        [5.3, 2.94],
        [5.3, 3.19],
        [5.9, 3.4],
        [5.9, 3.88],
        [5.3, 4.08],
        [5.3, 4.33],
        [5.9, 4.54],
        [5.9, 5.06],
        [5.43, 5.28],
        [5.43, 7.5],
        [0, 7.5],
      ],
      28,
    ),
  );
  const hips: AddPart = (name, m) => base(name, place(m, { scale: 0.938 }));
  hips(
    'ct-frame-pelvis',
    form([
      [47, 3.2, -3, 3],
      [48.5, 5, -5, 5],
      [52.5, 7.1, -6, 6.8],
      [57, 7.6, -5.5, 7],
      [58.5, 6.3, -4.8, 5.6],
    ]),
  );
  hips(
    'ct-shield',
    form([
      [47.65, 1.55, 3.4, 5.3],
      [48.4, 3.25, 3, 7.2],
      [51, 5, 2.4, 8.3],
      [55.9, 7.2, 1.6, 8.9],
      [57.5, 7.55, 1, 8.2],
      [58.2, 6.9, 1.5, 6.7],
    ]),
  );
  hips(
    'ct-shield-edge',
    form([
      [54.75, 4.4, 4.2, 8.95],
      [55.5, 6.25, 2, 9.48],
      [56.95, 7.51, 0.9, 9.15],
      [58.4, 6.99, 0.85, 7.42],
    ]),
  );
  const tail = planesOf(
    loft([
      [48.7, -2.95, 2.95, -5.6, -2.4],
      [52.45, -4.7, 4.7, -6.92, -2.7],
      [57.32, -5.35, 5.35, -6.05, -2.5],
    ]),
  );
  hips('ct-tail-rim', bevelled(tail, 0.64));
  hips(
    'ct-frame-tail',
    place(bevelled(inset(tail, 0.84), 0.48), { at: [0, -1.06, 0] }),
  );
  hips(
    'ct-tail',
    shell(
      [
        [50.35, -2.1, 2.1, -6.94, -4.85],
        [52.8, -3.1, 3.1, -7.45, -4.9],
        [55.98, -3.6, 3.6, -6.9, -4.85],
      ],
      0.39,
    ),
  );
  web(part);
  part(
    'ct-belly',
    shell(
      [
        [59.18, -3.05, 3.05, 6, 11.8],
        [63.8, -3.65, 3.65, 10, 16.42],
      ],
      0.46,
    ),
  );
  part(
    'ct-frame-intake',
    tile([0, 14.15, 61.76], [0, 1, -1], 5.86, 6.88, 0.16, 0.27),
  );
  part('ct-louvres', vent([0, 14.26, 61.76], [0, 1, -1], 5.3, 6.5, 6));
  const socket = { at: [0, 15.7, 66.2], scale: [1.15, 1, 1.11] } as const;
  part('ct-socket-rim', place(ring(2.19, 2.88, 3.38, 0.22, 32), socket));
  part(
    'ct-socket',
    place(
      lathe(
        [
          [0, 0],
          [2.27, 0],
          [2.27, 2.75],
          [2.04, 3.12],
          [0, 3.12],
        ],
        32,
      ),
      socket,
    ),
  );
  part(
    'ct-collar',
    form([
      [73, 8.65, -6.9, 6.35],
      [80.2, 8.2, -6.6, 6.15],
      [83.7, 6.9, -5.7, 4.45],
      [85.1, 5.0, -4.9, 2.25],
    ]),
  );
  part('ct-frame-pack', [
    ...form([
      [56.8, 6.31, -3.7, 0],
      [61.2, 7.3, -4.7, 0],
      [73, 8.7, -7.75, 2],
      [80.5, 7.75, -10.3, 1],
      [83.5, 6.85, -9.5, 0],
    ]),
    // Closes the dark bed between the towers, a hair behind both side beds.
    ...fin(
      shell(
        [
          [78.55, -1.2, 1.2, -7.95, -5.35, 0.3],
          [88.15, -1.2, 1.2, -10.95, -5.95, 0.3],
        ],
        0.2,
      ),
    ),
  ]);
  part(
    'ct-spine',
    [
      // Cap, body and lower block, with a lug at each lower corner.
      shell(
        [
          [75.2, -2.2, 2.2, -12.1, -4.5, 0.5],
          [79.4, -1.8, 1.8, -12.3, -4.5, 0.5],
        ],
        0.4,
      ),
      shell(
        [
          [69.9, -2.8, 2.8, -10.2, -3.6, 0.5],
          [76, -3.65, 3.65, -11.4, -4.5, 0.5],
        ],
        0.4,
      ),
      shell(
        [
          [60.7, -1.35, 1.35, -6.45, -2.4, 0.4],
          [70.4, -1.6, 1.6, -9.75, -3.6, 0.4],
        ],
        0.4,
      ),
      ...[-3.05, 3.05].map((x) =>
        shell(
          [
            [70.6, x - 0.75, x + 0.75, -10.8, -4, 0.3],
            [73.2, x - 0.75, x + 0.75, -11.35, -4, 0.3],
          ],
          0.3,
        ),
      ),
    ].flat(),
  );
  eachSide((s) => {
    const side = (name: string, mesh: Mesh) =>
      part((s > 0 ? 'rt-' : 'lt-') + name, s > 0 ? mesh : mirrorX(mesh));
    side(
      'drum',
      place(
        lathe(
          [
            [0, 0],
            [2.8, 0],
            [3.2, 0.45],
            [3.2, 8.3],
            [3.38, 8.65],
            [3.38, 10.95],
            [3.1, 11.55],
            [2.6, 11.55],
            [2.52, 10.35],
            [0, 10.35],
          ],
          26,
        ),
        { at: [10, -0.4, 70.72], scale: [0.89, 0.94, 1.06] },
      ),
    );
    side(
      'frame-drum',
      place(
        lathe(
          [
            [0, 0],
            [2.6, 0],
            [2.55, 1.1],
            [0, 1.1],
          ],
          20,
        ),
        { at: [10, 8.58, 70.72], scale: [0.89, 0.94, 1.06] },
      ),
    );
    side('vanes', vent([10, 9.96, 70.72], [0, 1, 0], 3.68, 4.1, 4));
    // Carry the middle bells up to the pack independently of the winglets.
    side(
      'frame-pack-bed',
      [
        shell([
          [58.6, 4.45, 7.2, -4.1, -0.5],
          [68.7, 4.9, 9.1, -7.22, -1, 1.6],
          [76.2, 5.6, 9.65, -10.58, -3.15, 1.2],
        ]),
        // A raised block fills the flank above the slats.
        shell(
          [
            [69.3, 6.5, 10.7, -7, -1.4, 0.9],
            [71.6, 6.5, 11.6, -8.1, -1.4, 1],
            [74.6, 6.47, 11, -8.2, -1.6, 0.9],
          ],
          0.45,
        ),
      ].flat(),
    );
    side(
      'frame-pack-ribs',
      vent([8.83, -4.25, 65.45], [1, -0.12, -0.23], 4.55, 7, 5),
    );
    const arch: AddPart = (name, mesh) => side(name, fin(mesh));
    arch(
      'bezel',
      shell(
        [
          [79.7, 0.6, 7.55, -9.6, -7, 0.9],
          [83.55, 0.23, 7.89, -11.9, -8, 1.1],
          [86.6, 0.45, 7.7, -12.9, -9, 1.0],
          [88.6, 0.8, 7.3, -12.6, -9.8, 0.9],
        ],
        0.56,
      ),
    );
    // A dark bed for the raised panel, and the hollow under the fin's arch.
    arch('frame-tower-recess', [
      ...tile([4.1, -8.86, 90.6], [0, 1, 1.129], 3.94, 1.9, 0.14, 0.23),
      ...shell(
        [
          [78.5, 0.05, 8.5, -8, -5.3, 0.4],
          [88.2, 0.05, 6.4, -11, -5.9, 0.4],
        ],
        0.3,
      ),
    ]);
    arch(
      'tower-panel',
      tile([4.1, -8.74, 90.7], [0, 1, 1.129], 3.46, 1.4, 0.19, 0.26),
    );
    // Each fin stands on an arch: a brow above the head and a leg that
    // spreads into the shoulder.
    arch('tower', [
      ...shell(
        [
          [85, 0.6, 7.6, -13.3, -8.4, 1.2],
          [87.4, 0.55, 7.8, -14.1, -5.24, 1.3],
          [92.4, 1.2, 6.9, -17.4, -10.9, 1.2],
        ],
        0.5,
      ),
      ...shell(
        [
          [77.6, 0.3, 7.8, -10.55, -6.5, 1.2],
          [88.4, 0.5, 7.6, -14.6, -9, 1.2],
        ],
        0.5,
      ),
      ...band(
        [
          [9, 77.6, 1.6, -7, 0.4],
          [8.8, 82.2, 1.6, -8, -1.2],
          [7.6, 85.8, 1.5, -10, -2.9],
          [5.6, 87.3, 1.4, -11, -3.9],
          [0.6, 87.6, 1.4, -11, -4.3],
        ],
        0.4,
      ),
    ]);
    // The tip narrows on every side to a small rounded end.
    arch(
      'tip',
      plates(
        loft([
          [91, 1.4, 6.7, -16.3, -10.4, 0.9],
          [98.5, 2.95, 5.25, -23.4, -18.2, 0.85],
        ]),
        {
          keep: [
            at([4.1, -19.6, 97.2], [0, -0.6, 1]),
            at([4.95, -19.6, 97.1], [1, -0.45, 0.75]),
            at([3.25, -19.6, 97.1], [-1, -0.45, 0.75]),
            at([4.1, -18.4, 97.3], [0, 0.45, 1]),
            at([4.1, -21.7, 95.9], [0, -1, 0.25]),
          ],
          bevel: 0.35,
        },
      ),
    );
    // The swept outer fins bracket the second row of exhausts.
    const wing = (x: number, y: number): [number, number, number] => [
      x * 0.938,
      y,
      77.1 - (x - 8) * 0.085,
    ];
    side('wing', beam(wing(8, -3.8), wing(16.1, -10), [6.7, 7], [4, 5.2], 0.8));
    side(
      'frame-wing-joint',
      beam(wing(15.4, -9.5), wing(17.15, -10.9), [3.4, 4.5], [3.2, 4.2], 0.6),
    );
    // Drawn in to a small rounded end.
    side(
      'wing-tip',
      hull(
        [
          beam(wing(15.9, -9.85), wing(20.1, -13.55), [3.3, 4.4], [2.3, 3.5]),
          beam(wing(19.5, -13), wing(20.8, -14.17), [2.1, 3.3], [1.4, 2.4]),
        ].flat(2),
      ),
    );
  });
}
