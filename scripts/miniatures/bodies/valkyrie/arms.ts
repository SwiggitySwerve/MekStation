import type { AddPart, Vec3 } from '../mesh';

import { alongLine } from '../plates';
import { at, fist, X, Y, Z } from '../sculpt';
import { box, eachSide, xdrum } from '../shapes';
import { place } from '../solids';
import { armour } from './hardware';

export function arms(add: AddPart): void {
  eachSide((s) => {
    const part: AddPart = (name, m) => add((s > 0 ? 'ra-' : 'la-') + name, m);
    const shoulder: Vec3 = [22.8 * s, 0, 82];
    const elbow: Vec3 = s > 0 ? [26.8, 3.8, 64.4] : [-23.8, -3.6, 64.2];
    part('frame-pivot', xdrum([s * 16.9, 0, 81.6], 4.9, 8));
    part(
      'mantle',
      place(
        armour(
          [
            [-5.3, -5.9, 5.6, -5.65, 5.85, 0.85],
            [-3, -6.5, 7.2, -6.5, 6.9, 1],
            [5.85, -6.5, 6.25, -6.15, 6.65, 0.95],
            [7, -5.6, 5.6, -5.5, 5.65, 0.9],
          ],
          [
            at([-2.55, 0, 0], [1, 0, -0.08]),
            Y(-3.7),
            at([0, 4, -2.92], [0.03, -0.065, 1]),
          ],
          [at([5.75, 0, 4.1], [1, 0, 1]), at([6.3, 6, 1], [1, 1, 0.08])],
          0.29,
        ),
        { at: shoulder, scale: [s * 0.965, 1, 1], rot: [0, -s * 6, 0] },
      ),
    );
    part(
      'frame-elbow-hub',
      xdrum([elbow[0] + s * 4.14, elbow[1], elbow[2]], 2.9, 1.24, s),
    );
    const upper = alongLine(elbow, shoulder);
    part('pivot-band', xdrum([s * 16.15, 0, 81.6], 5.03, 0.91, s, 16));
    part('frame-swing', upper(xdrum([0, 0, 11.8], 4.6, 10.2, s)));
    part(
      'upper',
      upper(
        armour(
          [
            [2.5, -4.2, 4.2, -4.3, 4.3, 1.8],
            [5, -4.62, 4.62, -4.9, 4.9, 2.3],
            [10.7, -4.7, 4.7, -5, 5, 2.2],
          ],
          [Z(5), X(s * 1.95), at([0, 0, 9.15], [0.09, 0, 1])],
        ),
      ),
    );
    part('bearing', upper(xdrum([s * 4.94, 0, 11.65], 2.83, 1.25, s)));
    part('frame-elbow', xdrum(elbow, 4, 8.7));
    const wrist: Vec3 = s > 0 ? [28.2, 19.9, 65.5] : [-29.3, 4.5, 50.4];
    const forearm = alongLine(elbow, wrist, [0, 0, 1]);
    part(
      'cuff',
      forearm(
        armour(
          [
            [0, -4.3, 4.3, -4.2, 4.1, 1.2],
            [5, -4.85, 4.85, -5.2, 5.1, 1.7],
            [14, -4.4, 4.4, -4.5, 4.6, 1.5],
            [16, -4, 4, -4.2, 4.1, 1.2],
          ],
          [Z(4.3), Z(13.7), Y(-2.5), Y(2.65)],
        ),
      ),
    );
    part(
      'ridge',
      forearm(
        armour([
          [3, -2.2, 2.2, 3.4, 5.25, 0.44],
          [5, -2.55, 2.55, 3.8, 5.93, 0.63],
          [12.7, -2.45, 2.45, 3.52, 5.27, 0.5],
          [14.6, -1.9, 1.9, 3.2, 4.8, 0.4],
        ]),
      ),
    );
    if (s > 0) {
      part(
        'intake',
        forearm(
          armour([
            [4, -3, 3, -6.5, -3],
            [11, -3.5, 3.5, -7.5, -3],
            [13, -3.1, 3.1, -7, -3],
          ]),
        ),
      );
      for (let i = 0; i < 4; i++) {
        const t = 6 + i * 1.48;
        part(
          'frame-slot-' + i,
          forearm(box(-3.52, 3.52, -7, -4.95, t, t + 0.63, 0.12)),
        );
      }
    } else fist(part, '', wrist, elbow, s, 1.17);
  });
}
