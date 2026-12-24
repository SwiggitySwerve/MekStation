import type { AddPart, Vec3 } from '../mesh';

import { alongLine } from '../plates';
import { at, tile, X } from '../sculpt';
import { box, mirrorX, type Side, xdrum } from '../shapes';
import { place } from '../solids';
import { foot } from './foot';
import { facing, hub, shell, socket } from './form';
import { shank } from './shank';

const thigh = 22.85;
const shin = 29.35;

// Solve for the front intersection of the two links in the knee plane.
function kneeAt(hip: Vec3, ankle: Vec3): Vec3 {
  const dy = hip[1] - ankle[1],
    dz = hip[2] - ankle[2];
  const d = Math.hypot(dy, dz);
  const x = 15.5;
  const a = shin ** 2 - (x - ankle[0]) ** 2;
  const b = thigh ** 2 - (x - hip[0]) ** 2;
  const rise = (d * d + a - b) / (2 * d);
  const bend = Math.sqrt(a - rise * rise);
  return [
    x,
    ankle[1] + (rise * dy + bend * dz) / d,
    ankle[2] + (rise * dz - bend * dy) / d,
  ];
}

export function leg(add: AddPart, s: Side): void {
  const part: AddPart = (tag, m) =>
    add((s > 0 ? 'rl-' : 'll-') + tag, s > 0 ? m : mirrorX(m));
  const hip: Vec3 = [11, -s * 1.5, 55];
  const ankle: Vec3 = [20, s > 0 ? -13 : 8, 7];
  const knee = kneeAt(hip, ankle);
  part('frame-hip', xdrum([9, hip[1], 55], 5.75, 12.2));
  part(
    'thigh',
    alongLine(
      knee,
      hip,
    )(
      shell(
        [
          [3.6, -4.3, 4.3, -4.4, 4.9, 1.3],
          [6.4, -5.3, 5.3, -5.9, 5.8, 1.6],
          [16, -5.6, 5.7, -6.3, 6.5, 1.8],
          [22, -5.2, 5.2, -5.3, 4.6, 1.6],
        ],
        [X(2.6), at([0, 0, 8.6], [0.25, 0, 1])],
      ),
    ),
  );
  part(
    'frame-thigh-rod',
    alongLine(
      knee,
      hip,
    )(
      shell([
        [6.2, -5.9, -3.4, -2.4, 1.6, 0.6],
        [15, -6.3, -3.4, -2.4, 1.6, 0.6],
      ]),
    ),
  );
  const own: AddPart = (tag, m) => part(tag, place(m, { at: hip }));
  own(
    'hip-shell',
    shell(
      [
        [-5.6, -4.1, 4.5, -5.9, 5, 1.6],
        [-2.5, -5.5, 5.6, -7.1, 7.2, 1.8],
        [3.4, -5.6, 5.6, -7.1, 7, 1.8],
        [6.1, -4.1, 4.7, -4.6, 4.5, 1.4],
      ],
      [at([0, 0.4, 0], [0, 1, 0])],
    ),
  );
  // One broad eight-sided plate, its lamp low on the inner edge.
  own(
    'hip-plate',
    facing([
      [5, -5.2, 4.6, -5, 5, 1.7],
      [7.4, -5.2, 4.5, -4.9, 4.7, 1.7],
      [9, -4.1, 3.2, -3.7, 3.4, 1.4],
    ]),
  );
  socket(own, 'hip-lamp', [-2.35, 8.95, -1.7], [0, 1, 0], 1.75);
  own(
    'hip-pod',
    facing(
      [
        [-7.2, 5, 11, -5.4, 5, 1.1],
        [-5.4, 4.5, 12.3, -6.4, 6.4, 1.4],
        [6.8, 4.5, 12.3, -6.4, 6.4, 1.4],
      ],
      [at([0, 4.6, 0], [0, 1, 0])],
    ),
  );
  own(
    'pod-face',
    facing([
      [5.6, 4.7, 12.1, -6.2, 6.2, 1.5],
      [7.9, 4.7, 12.1, -6.2, 6.2, 1.5],
      [8.4, 5.1, 11.7, -5.8, 5.8, 1.4],
    ]),
  );
  own('pod-panel', tile([12.25, -0.9, 0.6], [1, 0, 0], 7.8, 8.4, 0.42, 0.55));
  for (const y of [-3.6, 1.8])
    own(
      'frame-pod-bolt-' + (y < 0 ? 'rear' : 'front'),
      xdrum([12.6, y, -2.6], 0.45, 0.6, 1, 8),
    );
  own('pod-latch', box(11.2, 12.7, -2.2, 0.4, -6.2, -4, 0.25));
  own('pod-hinge', box(6.4, 10.2, 2.2, 5.4, 5.8, 7, 0.35));
  part('frame-knee', xdrum(knee, 4.7, 11.6, 1, 20));
  for (const o of [1, -1])
    hub(
      part,
      'knee-hub-' + (o > 0 ? 'outer' : 'inner'),
      [knee[0] + o * 5.6, knee[1], knee[2]],
      [o, 0, 0],
      5.1,
      [0, 0.5, 1],
    );
  const lower = alongLine(ankle, knee);
  shank((tag, m) => part(tag, lower(m)));
  part('frame-ankle', xdrum(ankle, 4.3, 12.6, 1, 16));
  foot((tag, m) => part(tag, m), ankle);
}
