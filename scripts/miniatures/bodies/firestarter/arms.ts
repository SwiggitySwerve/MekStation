/** Four sloping fuel bottles over each arm, protected by an outer guard.
 * Keep the right wrist higher and further forward than the left, with both
 * socket faces square to the firing line.
 * @spec docs/miniature-weapon-mounts.md */
import { type AddPart } from '../mesh';
import {
  beam,
  box,
  extrude,
  eachSide,
  mirrorX,
  pairs,
  slab,
  turned,
  xdrum,
} from '../shapes';
import { place } from '../solids';
import { HALF_WIDTH, SHOULDER } from './hull';

const armX = 29;
const inner = armX - 6.5;
const outer = armX + 6.5;
const elbow = 62;
const tankPitch = 7.3;
function tanks(part: AddPart): void {
  const pair = pairs(part);
  pair(
    'upper-arm',
    beam([armX, 0, 76], [armX, -3, elbow - 2], [10, 12], [9, 10], 1.3),
  );
  pair('yoke', box(SHOULDER + 0.8, 34, -8, 8, 71, 77, 1.5));
  pair(
    'guard',
    slab(
      [
        [70, armX + 2, HALF_WIDTH - 1, -5, 5],
        [74, armX + 2, HALF_WIDTH, -10, 10],
        [77, armX + 2, HALF_WIDTH, -9, 9],
        [79, armX + 2, HALF_WIDTH - 1, -7, 7],
      ],
      1,
    ),
  );
  const tank = turned(
    [0, 0, 0],
    [
      [0, -8],
      [2.5, -8],
      [3.45, -6.6],
      [3.45, 7.8],
      [3, 9],
      [1.7, 10],
      [0, 10.3],
    ],
    12,
  );
  for (const x of [-1, 1])
    for (const y of [-1, 1]) {
      const bottle = place(tank, {
        at: [armX - 0.7 + (x * tankPitch) / 2, (y * tankPitch) / 2, 81 - x],
        rot: [-12, -14, 0],
      });
      pair('tank-' + x + '-' + y, bottle);
    }
  pair('feed', beam([armX, -6, 74], [armX, -10, 66], [4, 4], [3, 3]));
  pair('feed-elbow', beam([armX, -10, 67], [armX, -6, elbow - 2], [3, 3]));
}

export function arms(part: AddPart): void {
  tanks(part);
  eachSide((s, tag) => {
    const add: AddPart = (name, mesh) =>
      part(name + tag, s > 0 ? mesh : mirrorX(mesh));
    const z = s > 0 ? 61 : 53;
    const end = s > 0 ? 24 : 16;
    add('elbow', xdrum([armX, -3, elbow], 5.6, 13, 1, 12));
    add(
      'receiver',
      slab(
        [
          [z - 7, inner + 0.5, outer - 0.5, 3, end - 1],
          [z - 4, inner, outer, -5, end - 1],
          [z + 5, inner, outer, -5, end - 1],
          [z + 7, armX - 5, armX + 5, 1, end - 3],
          [elbow + 2, armX - 5, armX + 5, -6, 2],
        ],
        1.4,
      ),
    );
    add('wrist', box(inner, outer, end - 4, end, z - 7, z + 7, 1.6));
    add('rail', box(34, HALF_WIDTH - 0.8, 1, end - 5, z - 4.5, z + 4.5, 0.8));
    add(
      'socket',
      extrude(
        [
          [armX - 5.7, z - 3.5],
          [armX - 3.5, z - 5.7],
          [armX + 3.5, z - 5.7],
          [armX + 5.7, z - 3.5],
          [armX + 5.7, z + 3.5],
          [armX + 3.5, z + 5.7],
          [armX - 3.5, z + 5.7],
          [armX - 5.7, z + 3.5],
        ],
        end - 1,
        end + 1.3,
      ),
    );
    for (const h of [-2, 2])
      add(
        'rib-' + h,
        box(
          HALF_WIDTH - 1.5,
          HALF_WIDTH,
          3,
          end - 7,
          z + h - 0.8,
          z + h + 0.8,
          0.35,
        ),
      );
    // A continuous return shroud. A separate straight hose under the
    // receiver is indistinguishable from a second barrel to the gallery.
    add(
      'return',
      slab(
        [
          [z - 8.8, armX - 2, armX + 2, 1, end - 7],
          [z - 6, armX - 3, armX + 3, -2, end - 4],
          [elbow, armX - 2, armX + 2, -6, 2],
        ],
        0.7,
      ),
    );
  });
}
