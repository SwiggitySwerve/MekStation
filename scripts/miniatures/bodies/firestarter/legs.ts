/** The no-base print is fused. Cut across both thighs below the lowered
 * muzzle, then fit a new hip bearing and leg plates to each closed leg.
 * @spec docs/miniature-weapon-mounts.md */
import { bounds, shells } from '../measure';
import { lerp, type AddPart, type Mesh } from '../mesh';
import {
  crossings,
  mergeNear,
  keepBehind,
  pickShells,
  upright,
} from '../printCut';
import { beam, box, eachSide, slab, xdrum } from '../shapes';
import { place } from '../solids';

const THIGH_CUT = 33.5;
const ABOVE_KNEE = THIGH_CUT - 0.5;

/** Front and centre of a horizontal slice, including on a long flat
 * face where the print has no vertices at the height of our new plate. */
function slice(mesh: Mesh, z: number) {
  const points = mesh.flatMap((t) => crossings(t, [0, 0, 1], z));
  if (!points.length) throw Error('Firestarter leg missing at height ' + z);
  const { lo, hi } = bounds(points.map((p) => [p, p, p]));
  const [x, y] = lerp(lo, hi, 0.5);
  return { x, y, front: hi[1] };
}

export function legs(print: Mesh, part: AddPart): void {
  const main = pickShells('Firestarter', upright(print, '-y')).take(
    'body',
    (s) => s.size[2] > 90,
  );
  const cutLegs = shells(keepBehind(main, [0, 0, THIGH_CUT], [0, 0, 1])).sort(
    (a, b) => a.lo[0] - b.lo[0],
  );
  if (
    cutLegs.length !== 2 ||
    cutLegs.some((l) => l.lo[2] > 0 || l.hi[2] !== THIGH_CUT)
  )
    throw Error(
      'Firestarter: expected two legs from the floor to the thigh cut',
    );
  const [left, right] = cutLegs.map((l) => slice(l.mesh, ABOVE_KNEE));
  const offset = [-(left.x + right.x) / 2, -(left.y + right.y) / 2, 0] as const;
  eachSide((s, tag) => {
    // Weld the hairline doubled facets between the calf bellows.
    const leg = place(mergeNear(cutLegs[s > 0 ? 1 : 0].mesh, 0.12), {
      at: offset,
    });
    part('leg' + tag, leg);
    const thigh = slice(leg, ABOVE_KNEE);
    const hip = [s * 11, 0, 43] as const;
    part(
      'femur' + tag,
      beam([thigh.x, thigh.y, THIGH_CUT - 4], hip, [10, 12], [11, 12], 2),
    );
    part('hip' + tag, xdrum(hip, 5.7, 13, s, 12));
    part(
      'thigh-plate' + tag,
      slab(
        [
          [
            THIGH_CUT - 3,
            thigh.x - 4,
            thigh.x + 4,
            thigh.front - 4,
            thigh.front + 1.5,
          ],
          [THIGH_CUT + 1, thigh.x - 5.6, thigh.x + 5.6, 1, thigh.front + 2.5],
          [hip[2] - 1, hip[0] - 5, hip[0] + 5, 1, 7.5],
        ],
        1.1,
      ),
    );
    const shin = slice(leg, 16),
      knee = slice(leg, 23);
    part(
      'greave' + tag,
      slab(
        [
          [9, shin.x - 4, shin.x + 4, shin.front - 6, shin.front + 2],
          [11, shin.x - 5.4, shin.x + 5.4, shin.front - 6, shin.front + 3],
          [20, shin.x - 6, shin.x + 6, shin.front - 6, shin.front + 3],
        ],
        1,
      ),
    );
    part(
      'knee' + tag,
      slab(
        [
          [19, knee.x - 4.5, knee.x + 4.5, knee.front - 5, knee.front + 2],
          [21, knee.x - 6.3, knee.x + 6.3, knee.front - 5, knee.front + 4],
          [26, knee.x - 6.3, knee.x + 6.3, knee.front - 5, knee.front + 4],
          [28, knee.x - 5, knee.x + 5, knee.front - 5, knee.front + 2],
        ],
        1.1,
      ),
    );
    const foot = slice(leg, 2);
    const toe = foot.front + 3;
    for (const direction of [-1, 1]) {
      const x = foot.x + s * direction * 3.15;
      part(
        (direction < 0 ? 'toe-inner' : 'toe-outer') + tag,
        slab(
          [
            [0, x - 2.9, x + 2.9, toe - 11, toe],
            [3.2, x - 2.9, x + 2.9, toe - 11, toe],
            [6.8, x - 2.4, x + 2.4, toe - 12, toe - 6],
          ],
          0.85,
        ),
      );
    }
    part(
      'instep' + tag,
      box(foot.x - 5, foot.x + 5, toe - 14, toe - 8, 3, 7.4, 1),
    );
  });
}
