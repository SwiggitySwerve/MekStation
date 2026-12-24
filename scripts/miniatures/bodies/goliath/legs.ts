/** Broad split shoes and front-facing armour for the four leg batteries. */
import { bounds } from '../measure';
import { lerp, type AddPart, type Mesh } from '../mesh';
import { crossings } from '../printCut';
import { beam, box, pairs, slab, xdrum } from '../shapes';
import { place } from '../solids';

/** Centre of a section of a leg, in the plane where a new part joins it. */
function axis(leg: Mesh, z: number) {
  const points = leg.flatMap((t) => crossings(t, [0, 0, 1], z));
  if (!points.length) throw Error('Goliath leg has no section at ' + z);
  const { lo, hi } = bounds(points.map((p) => [p, p, p]));
  return lerp(lo, hi, 0.5);
}

function shoe(part: AddPart, x: number, y: number) {
  const sole = box(x - 9.5, x + 9.5, y - 9, y + 8, 0, 5, 1.4);
  part('sole', sole);
  part(
    'instep',
    slab(
      [
        [3, x - 9, x + 9, y - 8, y + 9],
        [9, x - 7, x + 7, y - 7, y + 6],
      ],
      2,
    ),
  );
  part('ankle', xdrum([x, y, 9], 5.6, 17));
  for (const s of [-1, 1]) {
    const toe = x + s * 5;
    part(
      s < 0 ? 'inner-toe' : 'outer-toe',
      slab(
        [
          [0, toe - 4.3, toe + 4.3, y + 4, y + 18],
          [3, toe - 4.3, toe + 4.3, y + 4, y + 18],
          [6, toe - 3.8, toe + 3.8, y + 3, y + 12],
        ],
        1.3,
      ),
    );
  }
}

export function legs(part: AddPart, leg: Mesh, front: boolean) {
  const both = pairs(part);
  const add: AddPart = (name, mesh) =>
    both((front ? 'front-' : 'rear-') + name, mesh);
  add('leg', leg);
  const { lo, hi } = bounds(leg);
  const [hip, depth, z] = axis(leg, hi[2] - 9);
  // An axle and a recessed hub bridge the wider track at the back.
  const inner = 10;
  const hub = hip + 10;
  add('axle', xdrum([(hub + inner) / 2, depth, z], 7.7, hub - inner));
  add('boss', xdrum([hub, depth, z], 5.1, 3.2));
  const [cutX, cutY] = axis(leg, lo[2] + 1);
  const x = front ? cutX : cutX + 2;
  const y = front ? cutY : cutY + 14;
  shoe(add, x, y);
  const local: AddPart = (name, mesh) =>
    add(name, place(mesh, { at: [x, y, 0] }));
  if (front) {
    local(
      'greave',
      slab(
        [
          [10, -7.5, 7.5, -5, 10],
          [15, -9, 9, -7, 12],
          [27, -9, 9, -11, 7],
          [30, -7, 7, -10, 5],
        ],
        2,
      ),
    );
    local(
      'shin-plate',
      slab(
        [
          [12, -6, 6, 2, 12],
          [15, -7, 7, 3, 14],
          [25, -7, 7, 1, 14],
          [28, -6, 6, 0, 9],
        ],
        1.2,
      ),
    );
    const [joint, forward, height] = axis(leg, 39);
    const face = hi[1] + 2;
    add('knee', xdrum([joint, forward, height], 7.5, 19.2));
    add('knee-hub', xdrum([joint + 10, forward, height], 5, 3, 1, 10));
    add(
      'guard',
      slab(
        [
          [31, joint - 7, joint + 7, forward - 1, face - 2],
          [33, joint - 9, joint + 9, forward - 3, face],
          [51, joint - 9, joint + 9, forward - 8, face],
          [54, joint - 7, joint + 7, forward - 9, face - 4],
        ],
        2,
      ),
    );
  } else {
    add(
      'strut',
      beam([x, y, 9], [cutX, cutY, lo[2] + 7], [12, 13], [15, 16], 1.7),
    );
    local(
      'greave',
      slab(
        [
          [10, -7, 8, -7, 6],
          [16, -9, 10, -11, 10],
          [31, -10, 10, -18, 5],
          [39, -8, 7, -19, -7],
        ],
        2.5,
      ),
    );
    local(
      'outside-guard',
      slab(
        [
          [11, 1, 11, -8, 10],
          [14, -1, 13, -10, 12],
          [32, -1, 13, -13, 12],
          [36, 1, 10, -14, 6],
        ],
        1.6,
      ),
    );
    local('calf-plate', beam([12, 0, 14], [12, -3, 31], [4, 13], [4, 18], 1.4));
    local('heel-brace', beam([0, -5, 9], [0, -17, 34], [9, 7], [13, 8], 1.4));
    local('heel-plate', box(-6, 6, -21, -10, 17, 32, 1.4));
  }
}
