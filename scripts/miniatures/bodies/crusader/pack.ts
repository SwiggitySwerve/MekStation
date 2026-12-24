import { bounds } from '../measure';
import { mapVertices, type AddPart, type Mesh } from '../mesh';
import { at, tile, X, Z } from '../sculpt';
import { eachSide, mirrorX } from '../shapes';
import { grille, shell, tilt } from './form';

/** Twin rear housings with grilles facing aft and down, and stacks that open upward. */
export function pack(part: AddPart, base: AddPart): void {
  part(
    'ct-back-plate',
    shell(
      [
        [70.2, -3.6, 3.6, -11.6, -7, 0.8],
        [77.6, -4.2, 4.2, -12.1, -7, 0.9],
        [83.6, -3.4, 3.4, -10.6, -5, 0.9],
      ],
      [Z(75.2)],
    ),
  );
  eachSide((s) => {
    const own = s > 0 ? 'rt-' : 'lt-';
    const side: AddPart = (tag, m) => part(own + tag, s > 0 ? m : mirrorX(m));
    side(
      'pack',
      shell(
        [
          [64.6, 6, 12.8, -11.8, -4, 1.3],
          [71.6, 5.1, 15.2, -16.6, -4.8, 1.8],
          [83, 5.2, 15.8, -16.9, -4.5, 1.8],
          [88.6, 5.8, 15.6, -16, -3.7, 1.8],
          [91.4, 6.8, 14.9, -14.2, -5.3, 1.2],
        ],
        [Z(72.4), Z(84.2), at([12.4, -12, 78], [1, -0.12, 0])],
      ),
    );
    side(
      'pack-panel',
      tile([9, -16.8, 78.2], [0, -1, -0.02], 4.6, 7.6, 0.42, 0.7),
    );
    side(
      'pack-door',
      tile([15.55, -10.4, 78], [1, 0, -0.05], 6.4, 7.8, 0.4, 0.7),
    );
    grille(
      (tag, m) => side(tag, m),
      'exhaust',
      [9.6, -14.25, 67.9],
      [0, -0.83, -0.57],
      [5.6, 5.4],
      { slats: 5, share: 1 },
    );
    // Stand the finished stack exactly on its crown height.
    const tower: [string, Mesh][] = [
      [
        'stack',
        shell(
          [
            [88.4, 6.6, 15, -14, -6.6, 1],
            [98.7, 7.7, 13.9, -10.9, -6.6, 0.7],
          ],
          [X(9.2), X(12.3)],
          0.24,
        ),
      ],
      [
        'frame-stack-mouth',
        tile([10.8, -8.75, 98.68], [0, 0, 1], 4.7, 3, 0.05, 0.02),
      ],
      [
        'stack-rib',
        shell(
          [
            [88.6, 8.6, 13, -15, -11, 0.7],
            [95.4, 9, 12.6, -12.7, -10, 0.6],
          ],
          [],
          0.22,
        ),
      ],
      ...[-1, 0, 1].map((i): [string, Mesh] => [
        'stack-louvre-' + (i + 2),
        tile([10.8 + i * 1.55, -8.75, 98.68], [0, 0, 1], 0.45, 3.3, 0.16, 0.06),
      ]),
    ];
    const raised = tower.map(([tag, m]): [string, Mesh] => [
      tag,
      tilt(s > 0 ? m : mirrorX(m)),
    ]);
    const crown = s > 0 ? 100 : 98.7;
    const lift = crown - bounds(raised.flatMap(([, m]) => m)).hi[2];
    for (const [tag, m] of raised)
      base(
        own + tag,
        mapVertices(m, ([x, y, z]) => [x, y, z + lift]),
      );
  });
}
