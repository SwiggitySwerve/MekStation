/** Salvage the two legs from the solid print. The internal shells in the
 * knees, pelvis and arms are cavities and are deliberately left out. */
import { bounds, shells } from '../measure';
import { lerp, type AddPart, type Mesh } from '../mesh';
import { crossings, keepBehind, pickShells, upright } from '../printCut';
import { eachSide, extrude, mirrorX, pairs, slab, xdrum } from '../shapes';
import { place } from '../solids';
import { HIP, HIP_HALF, WAIST } from './layout';

/** Extent of the print at one of our fitting heights. */
function section(mesh: Mesh, z: number) {
  const slice = mesh.flatMap((t) => crossings(t, [0, 0, 1], z));
  if (!slice.length) throw Error('Charger print has no section at ' + z);
  const { lo, hi } = bounds(slice.map((p) => [p, p, p]));
  return { lo, hi, mid: lerp(lo, hi, 0.5) };
}

const KNEE = 30;
const STANCE = 13.5;
const GREAVE = 16;
const HIP_Y = -2;

/** Work in the positive half of the body for both legs. The sole, shin
 * and knee surfaces set the depths of the three overlapping plates. */
function armor(leg: Mesh, part: AddPart): void {
  const x = STANCE;
  const face = section(leg, KNEE).hi[1] + 2.5;
  const shin = section(leg, GREAVE).hi[1] + 3;
  const toe = section(leg, 1).hi[1] + 2;
  part(
    'kneecap',
    extrude(
      [
        [x - 6.5, KNEE - 2],
        [x - 5, KNEE - 5],
        [x + 5, KNEE - 5],
        [x + 6.5, KNEE - 2],
        [x + 6.5, KNEE + 4],
        [x + 4, KNEE + 6],
        [x - 4, KNEE + 6],
        [x - 6.5, KNEE + 4],
      ],
      face - 10,
      face,
      1,
    ),
  );
  part(
    'greave',
    slab(
      [
        [10, x - 5, x + 4, shin - 7, shin - 1],
        [12, x - 5.5, x + 6, shin - 8, shin],
        [20, x - 6, x + 6.5, shin - 8, shin],
        [25, x - 5, x + 5.5, shin - 6, face - 2],
      ],
      1.3,
    ),
  );
  const ankle = section(leg, 10);
  part('ankle', xdrum([ankle.hi[0] - 0.5, ankle.mid[1], 10], 3.8, 4, 1, 10));
  for (const s of [-1, 1]) {
    const center = x + s * 3.4;
    part(
      s === 1 ? 'toe-outer' : 'toe-inner',
      slab(
        [
          [0.4, center - 3, center + 3, toe - 10, toe - 0.5],
          [2, center - 3, center + 3, toe - 10, toe],
          [6, center - 2.7, center + 2.7, toe - 11, toe - 5],
        ],
        1,
      ),
    );
  }
}

export function legs(print: Mesh, part: AddPart): void {
  const { take } = pickShells('Charger', upright(print, '-y'));
  const standing = take(
    'standing hull',
    (s) => s.lo[2] < 1 && s.hi[2] > 95 && s.size[0] > 20,
  );
  const lower = keepBehind(standing, [0, 0, HIP + 3.5], [0, 0, 1], 1e-6);
  const center = section(lower, 1).mid[0];
  eachSide((s, tag) => {
    // The oblique plane cuts out the pelvis and clears the inside of the boot.
    const half = keepBehind(
      lower,
      [center + s * (HIP_HALF - 1), 0, HIP - 5],
      [-s, 0, 0.23],
      1e-6,
    );
    if (shells(half).length !== 1)
      throw Error('Charger print: split leg' + tag);
    const right = s === 1 ? half : mirrorX(half);
    const leg = place(right, {
      at: [
        STANCE - section(right, KNEE).mid[0],
        HIP_Y - section(right, HIP).mid[1],
        0,
      ],
    });
    const onLeg: AddPart = (name, mesh) =>
      part(name + tag, s === 1 ? mesh : mirrorX(mesh));
    onLeg('print-leg', leg);
    armor(leg, onLeg);
  });
  part(
    'pelvis',
    slab(
      [
        [HIP - 6, -5, 5, -6, 6],
        [HIP, -HIP_HALF, HIP_HALF, -10, 10],
        [WAIST - 2, -HIP_HALF, HIP_HALF, -9, 9],
      ],
      2,
    ),
  );
  part(
    'belt',
    extrude(
      [
        [-7, WAIST - 3],
        [7, WAIST - 3],
        [4, HIP - 4],
        [-4, HIP - 4],
      ],
      7,
      11.5,
      1,
    ),
  );
  pairs(part)(
    'skirt',
    slab(
      [
        [HIP - 2, HIP_HALF - 1, 16, -10, 9],
        [HIP + 2, HIP_HALF - 1, 17, -11, 8],
        [WAIST - 2, HIP_HALF - 2, 13, -8, 6],
      ],
      1.6,
    ),
  );
  pairs(part)('hip', xdrum([HIP_HALF, HIP_Y, HIP], 5.7, 7, 1, 12));
}
