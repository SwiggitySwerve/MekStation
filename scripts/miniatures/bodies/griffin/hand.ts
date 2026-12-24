import { type AddPart, type Vec3, sub, mul } from '../mesh';
import { alongLine } from '../plates';
import { fist, loft } from '../sculpt';
import { beam, zdrum, type Side } from '../shapes';
import { armor } from './panel';

export function hand(part: AddPart, wrist: Vec3, elbow: Vec3, s: Side): void {
  if (s > 0) {
    fist(part, 'frame-hand-', wrist, elbow, s, 1.1);
    return;
  }
  // Fingers trail the palm, then curl inward just at the last joint.
  // With +Z along the hanging palm, local +X is outboard on the left.
  const pose = alongLine(wrist, sub(mul(wrist, 2), elbow), [0, 1, 0]);
  const put: AddPart = (name, m) => part('frame-hand-' + name, pose(m));
  put('cuff', zdrum([0, 0, 0], 3.22, 4.3, 12));
  put(
    'palm',
    armor(
      loft([
        [0.62, -2.35, 2.75, -3.35, 3.3, 0.71],
        [4, -2.46, 3.26, -4.1, 3.72, 0.84],
        [5.9, -1.67, 3, -4.03, 3.42, 0.66],
      ]),
    ),
  );
  for (const [i, length] of [3.16, 3.87, 4.09, 3.45].entries()) {
    const y = -3.15 + i * 1.94;
    const bend: Vec3 = [0.55, y, 5.05 + length];
    put(
      'finger-' + i,
      beam([1.44, y, 4.58], bend, [2.35, 1.72], [2.08, 1.7], 0.31),
    );
    put(
      'tip-' + i,
      beam(
        [0.88, y, bend[2] - 0.43],
        [-1.26, y, bend[2] + 1.29],
        [1.83, 1.67],
        [1.66, 1.58],
        0.26,
      ),
    );
  }
  put(
    'thumb',
    beam(
      [-1.22, 2.74, 1.75],
      [-3.94, 3.05, 4.87],
      [2.42, 2.44],
      [2.17, 2.04],
      0.38,
    ),
  );
  put(
    'thumb-tip',
    beam(
      [-3.6, 3, 4.28],
      [-4.44, 2.24, 6.87],
      [2.15, 2.21],
      [1.85, 1.79],
      0.28,
    ),
  );
}
