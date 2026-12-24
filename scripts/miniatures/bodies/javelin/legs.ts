/** Keep the leg castings, including both pairs of jump jets. Fit the new
 * forward plates square to the torso even where the feet turn outwards. */
import { bounds } from '../measure';
import { type AddPart } from '../mesh';
import { box, extrude, slab, xdrum, yaw } from '../shapes';
import { middleOf } from '../stinger/faces';
import { type ILeg } from './print';

export function leg(limb: ILeg, part: AddPart): void {
  const { hip, thigh, knee, calf, ankle, boot, toe, jets, side, tag } = limb;
  const add: AddPart = (name, mesh) => part(name + tag, mesh);
  add('hip', hip);
  add('thigh', thigh);
  add('knee', knee);
  add('calf', calf);
  add('ankle', ankle);
  add('boot', boot);
  jets.forEach((jet, i) => add('jump-jet-' + i, jet));
  const [kx, ky, kz] = middleOf(knee);
  const rim = bounds(knee).size[0] * 0.5;
  add('knee-hub', xdrum([kx + side * rim, ky, kz], 3.9, 3.6, side, 10));
  const front = Math.max(bounds(thigh).hi[1], bounds(knee).hi[1]) + 3;
  const guard = extrude(
    [
      [-5, 5],
      [-3.7, 7],
      [3.7, 7],
      [5, 5],
      [5, -2],
      [3.3, -4],
      [-3.3, -4],
      [-5, -2],
    ].map(([x, z]) => [kx + x, kz + z]),
    ky + 1,
    front,
    0.85,
  );
  add('knee-guard', guard);
  const [cx, cy, cz] = middleOf(calf);
  const face = bounds(calf).hi[1] + 2.5;
  const base = cz - 6;
  const cap = cz + 5;
  add(
    'greave',
    slab(
      [
        [base, cx - 4.1, cx + 4.1, cy, face],
        [cap, cx - 5.6, cx + 5.6, cy, face],
        [cap + 1, cx - 4.2, cx + 4.2, cy, face - 1],
      ],
      1.1,
    ),
  );
  const [ax, ay, az] = middleOf(ankle);
  add(
    'ankle-hub',
    xdrum(
      [ax + (side * bounds(ankle).size[0]) / 2, ay, az],
      3.6,
      3.3,
      side,
      10,
    ),
  );
  // The new tread and paired steel toes follow the original boot's axis.
  const [tx, ty] = middleOf(toe);
  const angle = (Math.atan2(tx - ax, ty - ay) * 180) / Math.PI;
  const reach = Math.hypot(tx - ax, ty - ay);
  const end = ay + reach + 3;
  const tread: AddPart = (name, mesh) => add(name, yaw(mesh, ax, ay, angle));
  tread('sole', box(ax - 6, ax + 6, ay - 7, end, 0, 2.5, 0.7));
  for (const i of [-1, 1]) {
    const x = ax + i * 3;
    tread(
      'toe-' + i,
      slab(
        [
          [1.6, x - 2.8, x + 2.8, ay + 3, end],
          [3.6, x - 2.8, x + 2.8, ay + 3, end],
          [5.9, x - 2.4, x + 2.4, ay + 3, end - 4],
        ],
        0.7,
      ),
    );
  }
}
