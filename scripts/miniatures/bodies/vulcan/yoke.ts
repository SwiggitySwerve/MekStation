import { type AddPart, type Point2 } from '../mesh';
import { sx, xdrum, box } from '../shapes';
import { wing, type Section } from './parts';

// The lower edge rises from the spine to the shoulder joint.
const WING: Section[] = [
  [11.6, -5.9, 3.4, 81.4, 93],
  [17, -7, 5, 86.4, 95],
  [18.8, -6.6, 4.6, 86.6, 94.4],
];
// The raised plates and slats lie along the inner slope, before the crest.
const slope =
  (i: 1 | 2 | 3 | 4) =>
  (x: number): number => {
    const [a, b] = WING;
    return a[i] + ((b[i] - a[i]) * (x - a[0])) / (b[0] - a[0]);
  };
const back = slope(1),
  front = slope(2),
  under = slope(3),
  over = slope(4);

export function yoke(part: AddPart): void {
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'right' : 'left';
    part('wing-' + side, wing(WING, s, 1.2));
    part(
      'wing-top-' + side,
      wing(
        [11.7, 16.8].map((x) => [x, -2.8, 2.6, over(x) - 0.8, over(x) + 0.9]),
        s,
        0.6,
      ),
    );
    const face = (x: number): Point2 => [under(x) + 2, over(x) - 1.8];
    part(
      'wing-front-' + side,
      wing(
        [11.7, 16.6].map((x) => [
          x,
          front(x) - 0.7,
          front(x) + 0.8,
          ...face(x),
        ]),
        s,
        0.5,
      ),
    );
    for (const [i, t] of [
      [0, 0.2],
      [1, 0.58],
    ]) {
      part(
        'wing-slat' + i + '-' + side,
        wing(
          [12.4, 15.8].map((x) => {
            const [lo, hi] = face(x),
              z = lo + (hi - lo) * t;
            return [x, front(x) + 0.4, front(x) + 1.6, z, z + 1.2];
          }),
          s,
          0.3,
        ),
      );
    }
    part(
      'wing-rear-' + side,
      wing(
        [11.7, 16.6].map((x) => [x, back(x) - 0.8, back(x) + 0.7, ...face(x)]),
        s,
        0.5,
      ),
    );
    // gusset from the side torso's roof up to the wing underside, so no light shows at the root
    part(
      'wing-gusset-' + side,
      wing(
        [
          [11.6, -2.6, 2.4, 79.6, under(11.6) + 1.4],
          [14.4, -2.4, 2.2, 80, under(14.4) + 1.4],
        ],
        s,
        0.6,
      ),
    );
    // round joint face the arm hangs from; it stays on the wing when the arm is lost
    part('shoulder-socket-' + side, xdrum([17.3 * s, -1, 89], 2.9, 4, s, 20));
  }
  // The block behind the head sits above the cut. When it goes, the
  // ribbed frame remains visible at each side.
  part(
    'yoke-root',
    wing(
      [
        [-7.4, -5, 1.4, 81.75, 90.8],
        [7.4, -5, 1.4, 81.75, 90.8],
      ],
      1,
      0.8,
    ),
  );
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'right' : 'left';
    part(
      'yoke-rib-low-' + side,
      box(...sx(s, 6.9, 12.3), -5.6, 2.4, 81.75, 83.2, 0.4),
    );
    part(
      'yoke-rib-mid-' + side,
      box(...sx(s, 6.9, 12.3), -5.6, 2.4, 85.8, 87.3, 0.4),
    );
    part(
      'yoke-rib-top-' + side,
      box(...sx(s, 6.9, 12.3), -5.8, 2.8, 90.8, 92.3, 0.4),
    );
    part(
      'yoke-post-front-' + side,
      box(...sx(s, 6.9, 12.2), 1.6, 3.2, 81.75, 92, 0.5),
    );
    part(
      'yoke-post-back-' + side,
      box(...sx(s, 6.9, 12.2), -6.2, -4.6, 81.75, 92, 0.5),
    );
  }
  part(
    'yoke-bridge',
    wing(
      [
        [-9.2, -6, 1.6, 77.6, 81.6],
        [9.2, -6, 1.6, 77.6, 81.6],
      ],
      1,
      0.8,
    ),
  );
  part('fin-pedestal', box(-4, 4, -7.6, -2, 76.6, 81.6, 0.6));
}
