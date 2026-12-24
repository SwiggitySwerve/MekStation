import { type AddPart, lerp, type Point2 } from '../mesh';
import {
  sx,
  mx,
  xdrum,
  collar,
  ball,
  gun,
  turned,
  slab,
  box,
  beam,
} from '../shapes';
import { socket, wing } from './parts';

export function arms(part: AddPart): void {
  for (const s of [1, -1] as const) {
    const side = s > 0 ? 'right' : 'left';
    const mirror = mx(s);
    // Run from the yoke axle straight down to the wrist line in side view.
    // A shallow outward rake clears the side pods.
    const shoulder = mirror([22.5, -1, 89]);
    const elbow = mirror([26.2, -1, 67]);
    part('shoulder-ball-' + side, ball(shoulder, 3.6, 16));
    part(
      'shoulder-cap-' + side,
      wing(
        [
          [19.2, -5.2, 3.2, 86.2, 94],
          [22.8, -5.2, 3.2, 85.8, 93.2],
          [25.8, -4.4, 2.4, 86.6, 91.4],
        ],
        s,
        1.2,
      ),
    );
    part(
      'shoulder-crest-' + side,
      wing(
        [
          [20.2, -3.2, 1.4, 92.9, 94.6],
          [23.4, -3.2, 1.4, 92, 93.7],
        ],
        s,
        0.5,
      ),
    );
    part(
      'shoulder-face-' + side,
      wing(
        [
          [20.2, 2.6, 4, 87.6, 91.8],
          [24.2, 2.2, 3.6, 87.6, 90.8],
        ],
        s,
        0.4,
      ),
    );
    part(
      'upper-arm-' + side,
      beam(
        lerp(shoulder, elbow, 0.1),
        lerp(shoulder, elbow, 0.92),
        [3.4, 3.8],
        [3.2, 3.6],
        0.7,
      ),
    );
    part(
      'bicep-' + side,
      beam(
        lerp(shoulder, elbow, 0.43),
        lerp(shoulder, elbow, 0.8),
        [4, 5],
        [3.8, 4.6],
        0.8,
      ),
    );
    part('elbow-' + side, xdrum(elbow, 2.9, 6.2, s, 20));
    part(
      'forearm-' + side,
      beam(elbow, mirror([26.2, 9.6, 67]), [5.4, 5.8], [6.4, 6.6], 1.3),
    );
    part(
      'forearm-top-' + side,
      slab(
        [
          [69.4, ...sx(s, 24, 28.4), 2.8, 10.6],
          [71, ...sx(s, 24.8, 27.6), 3.8, 9.2],
        ],
        0.5,
      ),
    );
    part(
      'forearm-flank-' + side,
      slab(
        [
          [64, ...sx(s, 28, 30.5), 2, 12],
          [70, ...sx(s, 28, 30.5), 2, 12],
        ],
        0.4,
      ),
    );
    part('wrist-' + side, socket(mirror([26.2, 10.4, 67]), 2.6, 3.6));
    part(
      'cradle-' + side,
      slab(
        [
          [63.2, ...sx(s, 23.4, 29), 11.4, 15.2],
          [64.8, ...sx(s, 22.4, 30), 11, 15.6],
          [69.2, ...sx(s, 22.4, 30), 11, 15.6],
          [70.8, ...sx(s, 23.4, 29), 11.4, 15.2],
        ],
        0.9,
      ),
    );
  }
  // A different radius at the bore keeps the gun and collar separate in the file.
  function wrist(side: 'ra' | 'la', name: string, profile: Point2[]): void {
    const x = side === 'ra' ? 26.2 : -26.2;
    part(side + '-collar', collar(x, 15.6, 67, 4.4, 2.2, 1.2, 12));
    part(side + '-plug', socket([x, 15.9, 67], 1.7, 1.5));
    part('WEAPON-' + name, gun(x, 16.4, 67, profile));
  }
  wrist('ra', 'flamer', [
    [0, 0],
    [2.8, 0],
    [2.8, 4],
    [1.9, 4.5],
    [1.9, 9.2],
    [3.5, 12.4],
    [3.5, 13.2],
    [2.5, 13.2],
    [1.2, 11.2],
    [0, 11.2],
  ]);
  wrist('la', 'machine-gun', [
    [0, 0],
    [3.3, 0],
    [3.3, 3.6],
    [3, 4],
    [3, 8],
    [3.5, 8.3],
    [3.5, 10.4],
    [1.7, 10.4],
    [1.7, 9],
    [0, 9],
  ]);
  // The right upper arm carries the fuel bottle and the left carries the ammunition drum.
  part(
    'fuel-bottle',
    turned(
      [28.4, -0.4, 75.6],
      [
        [0, -3.8],
        [1.2, -3.6],
        [1.7, -2.8],
        [1.7, 2.8],
        [1.2, 3.6],
        [0, 3.8],
      ],
      16,
    ),
  );
  part('fuel-bracket', box(25, 27.6, -1.6, 0.8, 73.6, 77.6, 0.4));
  part('ammo-drum', xdrum([-28, 0.4, 75.6], 2.4, 2.8, -1, 20));
  part('ammo-bracket', box(-27.4, -24.6, -1.2, 1.8, 73.6, 77.6, 0.4));
}
