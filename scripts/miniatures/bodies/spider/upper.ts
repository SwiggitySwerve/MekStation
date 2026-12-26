import type { AddPart, Mesh } from '../mesh';

import { bevelled, inset, planesOf } from '../plates';
import { at, loft, plates, tile, vent, Z } from '../sculpt';
import { beam, eachSide, mirrorX, turned, ring } from '../shapes';
import { lathe, place } from '../solids';
import { form, shell } from './forms';
import { web } from './web';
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
  part(
    'ct-frame-pack',
    form([
      [56.8, 6.31, -3.7, 0],
      [61.2, 7.3, -4.7, 0],
      [73, 8.7, -7.75, 2],
      [80.5, 7.75, -10.3, 1],
      [83.5, 6.85, -9.5, 0],
    ]),
  );
  part(
    'ct-spine',
    plates(
      loft([
        [60.7, -1.35, 1.35, -6.45, -2.4],
        [66.9, -3.5, 3.5, -10.55, -3.6],
        [75.25, -4.12, 4.12, -12.8, -4.5],
        [81.6, -1.8, 1.8, -12.4, -4.5],
      ]),
      { cuts: [Z(67.2), Z(75.8)], gap: 0.4, bevel: 0.45 },
    ),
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
      shell([
        [58.6, 4.45, 7.2, -4.1, -0.5],
        [68.7, 4.9, 9.1, -7.22, -1, 1.6],
        [76.2, 5.6, 9.65, -10.58, -3.15, 1.2],
      ]),
    );
    side(
      'frame-pack-ribs',
      vent([8.83, -4.25, 65.45], [1, -0.12, -0.23], 4.55, 7, 5),
    );
    side(
      'bezel',
      shell(
        [
          [79.7, 0.6, 7.55, -11.7, -5.4, 1.35],
          [83.55, 0.23, 7.89, -14.3, -6.15, 1.1],
          [85.6, 0.65, 7.62, -13.95, -6.4, 1.0],
          [86.72, 0.92, 7.22, -12.72, -7.45, 0.9],
        ],
        0.56,
      ),
    );
    side(
      'frame-tower-recess',
      tile([4.03, -6.18, 89.2], [0, 1, 1.17], 3.94, 2.36, 0.14, 0.23),
    );
    side(
      'tower-panel',
      tile([4.03, -6.06, 89.32], [0, 1, 1.17], 3.46, 1.85, 0.19, 0.26),
    );
    side(
      'tower',
      plates(
        loft([
          [77.6, 0.3, 7.8, -10.55, -0.55, 1.5],
          [87.2, 0.4, 7.65, -12.7, -4.35, 1.5],
          [94, 1, 6.96, -16.1, -10.5, 1.4],
        ]),
        { cuts: [at([0, -5, 88], [0, -0.3, 1])], bevel: 0.56 },
      ),
    );
    side(
      'tip',
      shell(
        [
          [92, 1.6, 6.7, -15.5, -11.1],
          [100, 2.44, 6.1, -21.2, -18.5, 0.8],
        ],
        0.42,
      ),
    );
    // A shallow rise along the swept edge leaves the tips visible above
    // the two shoulder heights after the torso leans forward.
    const wing = (x: number, y: number): [number, number, number] => [
      x * 0.938,
      y,
      83.52 + (x - 8) * 0.056,
    ];
    side(
      'wing',
      beam(wing(8, -3.8), wing(16.1, -10), [6.7, 7], [5, 5.7], 0.95),
    );
    side(
      'frame-wing-joint',
      beam(wing(15.4, -9.5), wing(17.15, -10.9), [4.65, 5], [4.28, 4.64], 0.83),
    );
    side(
      'wing-tip',
      beam(wing(16.9, -10.68), wing(20.6, -14), [4.1, 4.6], [2.9, 3.3], 0.65),
    );
  });
}
