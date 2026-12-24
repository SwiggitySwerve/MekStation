import { rack } from '../concave';
import { HEAD_DROP } from '../galleryCuts';
import { type AddPart, type Vec3 } from '../mesh';
import { box, pairs, slab, turned, xdrum, zdrum } from '../shapes';
import { hull } from '../solids';
import { ARM, BAY, CENTRE, CHEST_BASE, GLASS, SHOULDER, WAIST } from './layout';

const cut = GLASS - HEAD_DROP;

export function cab(part: AddPart): void {
  part('neck-collar', zdrum([0, 0, cut - 1], 6.4, 1.5, 12));
  part('neck', zdrum([0, 0, cut + 0.5], 5, 5, 12));
  part(
    'cab',
    slab(
      [
        [cut + 1.6, -6, 6, -5.4, 5.4],
        [GLASS - 0.6, -7.2, 7.2, -6.6, 7.2],
        [90.5, -7.2, 7.2, -6.6, 8.3],
      ],
      1.3,
    ),
  );
  // A continuous, forward leaning window under a square sun shade.
  part(
    'glass',
    slab(
      [
        [GLASS, -6.2, 6.2, 4.5, 7.9],
        [90.3, -6.2, 6.2, 5.5, 9],
      ],
      0.9,
    ),
  );
  part(
    'roof',
    slab(
      [
        [90, -7.9, 7.9, -7.2, 10],
        [91.4, -7.9, 7.9, -7.2, 10],
        [92.4, -6.8, 6.8, -6, 8.7],
      ],
      1,
    ),
  );
}

// A flared skirt with a recessed exhaust, open downward.
export function bell(at: Vec3, r: number, height: number) {
  return turned(
    at,
    [
      [0, height],
      [0.62 * r, height],
      [0.62 * r, height * 0.72],
      [r, 1.3],
      [r, 0],
      [0.72 * r, 0],
      [0.56 * r, height * 0.54],
      [0, height * 0.54],
    ],
    10,
  );
}

function jumpPack(part: AddPart): void {
  const both = pairs(part);
  const shoulderBase = 63;
  const floor = WAIST + 0.4;
  part(
    'backpack',
    slab(
      [
        [62, -6, 6, -15, -6],
        [65, -6, 6, -17, -6],
        [77, -6, 6, -17, -6],
        [81, -5, 5, -12, -6],
      ],
      1,
    ),
  );
  part('centre-bell', bell([0, -12, floor], 4.9, shoulderBase - floor));
  both(
    'jet-pod',
    slab(
      [
        [shoulderBase, BAY - 5.2, BAY + 5, -20, -6],
        [76, BAY - 5.2, BAY + 5, -20, -6],
        [82, BAY - 4.8, BAY + 4, -13, -7],
      ],
      0.9,
    ),
  );
  for (const y of [-6, -15.6])
    both('jet-bell' + y, bell([BAY, y, floor], 4.65, shoulderBase + 1 - floor));
  // Louvres on the return ducts, either side of the centre engine.
  both('duct', box(6.8, CENTRE - 0.5, -12, -6, 63, 79, 0.8));
  for (const z of [66, 70, 74])
    both('rib' + z, box(7.3, CENTRE - 1, -13.2, -11, z, z + 2, 0.35));
}

export function chest(part: AddPart): void {
  const both = pairs(part);
  const top = cut - 0.4;
  // Run the core through the seam, with the taller side walls outside the cut.
  const wall = CENTRE - 0.05;
  const core = wall + 0.4;
  part(
    'core',
    slab(
      [
        [CHEST_BASE, -9, 9, -7, 6],
        [62, -core, core, -9, 7.6],
        [79, -core, core, -9, 7.6],
        [top, -core, core, -7, 3.6],
      ],
      0.55,
    ),
  );
  part(
    'sternum',
    slab(
      [
        [CHEST_BASE + 0.6, -6, 6, 4, 8.6],
        [61, -8, 8, 4, 9.6],
        [79, -8, 8, 4, 9.6],
        [top, -6.4, 6.4, 3, 7.4],
      ],
      1,
    ),
  );
  const face = 11;
  part(
    'upper-hatch',
    slab(
      [
        [69.2, -7.6, 7.6, 6, face],
        [77.6, -7.6, 7.6, 6, face],
        [78.6, -6.6, 6.6, 6, face],
      ],
      0.55,
    ),
  );
  part(
    'lower-hatch',
    slab(
      [
        [61, -6.2, 6.2, 6, face],
        [63, -7.5, 7.5, 6, face],
        [68.6, -7.5, 7.5, 6, face],
      ],
      0.55,
    ),
  );
  part(
    'collar-plate',
    slab(
      [
        [79, -7.8, 7.8, 6, 12.2],
        [81, -7.6, 7.6, 6, 11],
        [top, -6.4, 6.4, 5, 7],
      ],
      0.6,
    ),
  );
  for (const z of [67, 71.2, 75.4])
    both('intake' + z, box(8.6, CENTRE - 0.6, 6.6, 8.8, z, z + 2, 0.35));
  both(
    'side',
    slab(
      [
        [CHEST_BASE, wall, ARM - 2.4, -7, 6.5],
        [65, wall, ARM, -9, 7.6],
        [82, wall, ARM, -9, 7.6],
        [84, wall, ARM - 0.8, -8, 6.6],
      ],
      0.5,
    ),
  );
  // Step back toward the waist. Keep the edges of the large doors flat
  // nearly to the seam so that a full LRM 15 sits on each face.
  const inside = CENTRE + 0.15;
  const outside = ARM - 0.15;
  both('upper-door', box(inside, outside, 5, 10.3, 74.05, 83, 0.23));
  both('middle-door', box(inside, outside, 5, 9.5, 64.75, 73.65, 0.23));
  both(
    'lower-door',
    slab(
      [
        [57.4, wall, ARM - 1.6, 5, 8.7],
        [64.3, inside, outside, 5, 8.7],
      ],
      0.3,
    ),
  );
  both('socket', xdrum([ARM - 0.6, SHOULDER.y, SHOULDER.z], 5.4, 1.6, 1, 12));
  jumpPack(part);
  part('deck', box(-outside, -inside, -8, 9.4, 82.8, 84.6, 0.3));
  part(
    'radiator',
    slab(
      [
        [83, -outside, -inside, -13, -3],
        [88, -BAY - 4, -BAY + 4, -12, -5.4],
      ],
      0.8,
    ),
  );
  for (const dy of [-11, -8])
    part(
      'radiator-fin' + dy,
      box(-BAY - 3.8, -BAY + 3.8, dy, dy + 1.5, 87, 89, 0.3),
    );
}

export function launchDrum(part: AddPart): void {
  const x = BAY,
    z = 93.6,
    half = (ARM - CENTRE) / 2 - 0.05;
  const front = 10.5,
    back = -15;
  // A long octagonal case, with a flat band and a square removable insert.
  const caseShell = (w: number, h: number, k: number, y0: number, y1: number) =>
    hull(
      [y0, y1].flatMap((y) =>
        [-1, 1].flatMap((i) =>
          [-1, 1].flatMap((j): Vec3[] => [
            [x + i * w, y, z + j * (h - k)],
            [x + i * (w - k), y, z + j * h],
          ]),
        ),
      ),
    );
  part(
    'drum-cradle',
    slab(
      [
        [83, x - half, x + half, -11, 5],
        [89, x - 4.6, x + 4.6, -11, 5],
      ],
      0.7,
    ),
  );
  part('drum-case', caseShell(half - 0.4, 5.8, 3, back, 5));
  part('drum-band', caseShell(half, 6.3, 3, back + 5.6, back + 8.4));
  part('drum-cap', caseShell(3.6, 3.8, 1.8, back - 1, back + 1));
  part('drum-mouth', caseShell(half, 100 - z, 0.55, 2.2, front));
  const wells: Vec3[] = [];
  // Three staggered rows. A medium LRM tube is 1.48 across at print height.
  for (const j of [-1, 0, 1]) {
    const n = j === 0 ? 4 : 3;
    for (let i = 0; i < n; i++)
      wells.push([x + (i - (n - 1) / 2) * 2.35, z + j * 2.8, 0.74]);
  }
  part(
    'WEAPON-lrm10',
    rack(
      x - 5.25,
      x + 5.25,
      front - 1.4,
      front + 2.5,
      z - 5.1,
      z + 5.1,
      wells,
      2,
      0.2,
      10,
    ),
  );
}
