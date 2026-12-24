/**
 * Centre torso (a hooded six-sided weapon port under a keel), abdomen, side
 * torsos and the chest weapons.
 */
import { prism, rack } from '../concave';
import { type AddPart, type Point2, type Vec3 } from '../mesh';
import {
  box,
  eachSide,
  extrude,
  frame,
  side,
  slab,
  sx,
  turned,
  vents,
  type Side,
} from '../shapes';
import { hull } from '../solids';
import {
  CENTRE_EDGE,
  CHEST_TOP,
  NECK,
  PLATE_BACK,
  SIDE_EDGE,
  tenth,
  TORSO_TOP,
} from './layout';

/** The chest plates end just inside the centre torso's own edge. */
const PLATE_EDGE = CENTRE_EDGE - 0.02;

/** The chest plates' edge along the weapon bay: the lower edge of the keel above
 * it and the upper edge of the chin below it. */
const plateEdge = (s: number, z: number): Vec3[] => [
  [PLATE_EDGE * s, PLATE_BACK, z],
  [PLATE_EDGE * s, 10.8, z],
  [6 * s, 11.8, z],
];
/** The flat underside of the side torsos' brows; the bezels end against it. */
const BROW_Z = 80.8;

/** A shallow bay with a shuttered hatch for a floor: a closed panel when
 * empty, a mount when a weapon is fitted. */
function weaponBay(part: AddPart): void {
  eachSide((s, tag) =>
    part(
      'bay-cheek' + tag,
      box(...sx(s, 4.4, PLATE_EDGE), PLATE_BACK, 11, 69.6, 80.4, 0.5),
    ),
  );
  // Four bars making a six-sided port, pointed at the sides, around an opening
  // 2 * half wide from bottom to top.
  const [half, bottom, top] = [4.1, 72.3, 77.5];
  const middle = (bottom + top) / 2;
  // Half widths of the top and bottom bars' two long edges.
  const [long, short] = [5.3, 4.4];
  const bars: Point2[][] = [
    [
      [-long, top],
      [long, top],
      [short, 78.8],
      [-short, 78.8],
    ],
    [
      [-short, 71],
      [short, 71],
      [long, bottom],
      [-long, bottom],
    ],
    ...[-1, 1].map((s): Point2[] => [
      [s * half, bottom - 0.3],
      [s * half, top + 0.3],
      [s * 5.1, top + 0.3],
      [s * 6.8, middle],
      [s * 5.1, bottom - 0.3],
    ]),
  ];
  for (const [i, outline] of bars.entries())
    part('bay-frame' + i, prism(outline, 9.6, 12));
  // A sloped hood over the top edge.
  part(
    'bay-hood',
    hull(
      [-1, 1].flatMap((s): Vec3[] => [
        [5.8 * s, 9.6, 77.9],
        [4.6 * s, 13.2, 77.4],
        [4.6 * s, 13.2, 78.2],
        [5.8 * s, 9.6, 79.8],
      ]),
    ),
  );
  part('bay-hatch', box(-4.6, 4.6, PLATE_BACK, 4.5, 71.6, 78.2, 0.3));
  for (const [i, z] of [73.3, 74.9, 76.5].entries())
    part('bay-slat' + i, box(-3.6, 3.6, 4.2, 5, z - 0.45, z + 0.45, 0.2));
  eachSide((s, tag) =>
    part(
      'bay-hinge' + tag,
      box(...sx(s, 3.2, 4.4), 3.6, 5.2, 72.4, 77.4, 0.25),
    ),
  );
  eachSide((s, tag) =>
    part(
      'keel-chevron' + tag,
      side(s, [
        [0.6, 11, 81.8],
        [7.4, 9.4, 83.4],
        [7.4, 9.4, 84.2],
        [0.6, 11, 83],
        [0.6, 8, 81.8],
        [7.4, 6.6, 83.4],
        [7.4, 6.6, 84.2],
        [0.6, 8, 83.2],
      ]),
    ),
  );
}

export function centreTorso(part: AddPart): void {
  part(
    'chest-keel',
    hull([
      [0, 13.2, 81.4],
      ...[-1, 1].flatMap((s): Vec3[] => [
        ...plateEdge(s, 79.4),
        [9.2 * s, 10.6, 82.4],
        [7 * s, 7, CHEST_TOP],
        [8.8 * s, PLATE_BACK, CHEST_TOP],
      ]),
    ]),
  );
  part(
    'chest-chin',
    hull([
      ...[-1, 1].flatMap((s): Vec3[] => [
        ...plateEdge(s, 70.8),
        [6.4 * s, 9, 66.4],
        [6.4 * s, PLATE_BACK, 66.4],
      ]),
      [0, 12.4, 69.2],
      [0, 9.6, 65.4],
    ]),
  );
  weaponBay(part);
  // Eight-sided collar round the neck: the gap inside it is the neck groove.
  // Its top is flush with TORSO_TOP.
  const base = 83;
  const rise = tenth(TORSO_TOP - base);
  const bore = NECK.r + 1;
  part(
    'neck-collar',
    turned(
      [0, NECK.y, base],
      [
        [bore, 0],
        [7.2, 0],
        [7.2, 1],
        [6.8, rise],
        [bore, rise],
        [bore, 0],
      ],
      8,
    ),
  );
  abdomen(part);
}

/** Stepped plates and a chevron. */
function abdomen(part: AddPart): void {
  part(
    'abdomen',
    slab(
      [
        [62.6, -5.8, 5.8, -5.6, 6.4],
        [68.6, -7.6, 7.6, -6.4, 8],
      ],
      1.6,
    ),
  );
  part(
    'abdomen-plate',
    extrude(
      [
        [-5.4, 67.4],
        [5.4, 67.4],
        [5.4, 65.4],
        [0, 62.8],
        [-5.4, 65.4],
      ],
      5,
      9.4,
      0.5,
    ),
  );
  part('abdomen-step', box(-4, 4, 4, 7.8, 61.8, 63.8, 0.4));
  eachSide((s, tag) =>
    part(
      'abdomen-flank' + tag,
      slab(
        [
          [62.8, ...sx(s, 4.6, 7.8), -3.4, 4.6],
          [68.8, ...sx(s, 6.6, 9.6), -4.4, 6],
        ],
        0.8,
      ),
    ),
  );
}

/** Side torsos start just outside the planes they part at. */
export function sideTorsos(part: AddPart): void {
  eachSide((s, tag) => {
    part(
      'torso' + tag,
      side(s, [
        [SIDE_EDGE, -6.8, 70],
        [SIDE_EDGE, 7.6, 70],
        [SIDE_EDGE, -7.6, 82],
        [SIDE_EDGE, 8.8, 81],
        [SIDE_EDGE, -5, 86.2],
        [SIDE_EDGE, 4.6, 86.2],
        [14.4, -5.6, 67.4],
        [14.4, 6, 67.4],
        [17, -6, 73],
        [17, 8, 73],
        [17.4, -5.8, 80.5],
        [17.4, 7.8, 80.5],
        [15.8, -4, 85.8],
        [15.8, 3.6, 85.8],
      ]),
    );
    part(
      'torso-skirt' + tag,
      side(s, [
        [SIDE_EDGE, 4, 70.4],
        [SIDE_EDGE, 10.2, 70.4],
        [16.4, 4, 70.8],
        [16.4, 9.4, 70.8],
        [SIDE_EDGE, 4, 66.6],
        [SIDE_EDGE, 8, 66.6],
        [13.8, 4, 66.6],
        [13.8, 7.6, 66.6],
      ]),
    );
    part(
      'torso-brow' + tag,
      side(s, [
        [SIDE_EDGE, 3, BROW_Z],
        [SIDE_EDGE, 10.6, BROW_Z],
        [17.4, 3, BROW_Z],
        [17.2, 9.4, BROW_Z],
        [SIDE_EDGE, 3, 85],
        [SIDE_EDGE, 8, 84.2],
        [15.8, 3, 84.8],
        [15.8, 6.8, 84],
      ]),
    );
  });
}

/** Right chest: a five-tube missile rack in a bezel. Left chest: an intake in
 * the matching bezel. */
export function chestWeapons(part: AddPart): void {
  const bezel = (s: Side, name: string): void => {
    const span = sx(s, SIDE_EDGE + 0.02, 17.4);
    const bars = frame(...span, 70.6, BROW_Z, 6.8, 10.6, 0.9);
    for (const [i, mesh] of bars.entries()) part(name + i, mesh);
  };
  bezel(1, 'rt-bezel');
  // The rack's box. Its tubes and the left intake sit on its centre.
  const [x0, x1] = [10.5, 17];
  const [z0, z1] = [72, 79.4];
  const rx = (x0 + x1) / 2;
  const rz = (z0 + z1) / 2;
  const r = 1.05;
  part(
    'WEAPON-lrm5',
    rack(x0, x1, 7, 11.6, z0, z1, [
      [rx - 1.6, rz + 1.8, r],
      [rx + 1.6, rz + 1.8, r],
      [rx, rz, r],
      [rx - 1.6, rz - 1.8, r],
      [rx + 1.6, rz - 1.8, r],
    ]),
  );
  bezel(-1, 'lt-bezel');
  part('lt-intake', vents([-rx, 9.6, rz], 6, 7.6, 4));
}
