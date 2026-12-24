/**
 * The Stinger's shoulders: the artist's pauldron, shoulder block and three
 * jump jets a side, joined so that a lost arm leaves whole, with a roof plate,
 * a hub and lips on the jets.
 */
import { add, mul, sub, type AddPart, type Point2, type Vec3 } from '../mesh';
import { tubeEnd } from '../printCut';
import { eachSide, facePart, pairs } from '../shapes';
import { hull, lathe } from '../solids';
import { backSlope, middleOf } from './faces';
import { addStruts, fitTube, inward, tie, towardAxis } from './links';
import { disc } from './parts';
import { type IPrintShells } from './print';

/** The artist's jets on each shoulder. */
const JETS = ['jetInner', 'jetOuter', 'jetLower'] as const;
/** Two depths below a jet's rear end, clear of its rim and of its collar. */
const STRAIGHT = [4, 12] as const;

/** An eight-sided lip clearly wider than the artist's tube, which ends flat
 * inside it. Along the jet's axis, from its rear end. A shallower bore passes
 * for a flat face, and the rear guns of a side torso seat on it. */
const LIP = { outer: 3.5, bore: 1.25, length: 3.6, tubeEnd: 2.2 };
const LIP_PROFILE: Point2[] = [
  [LIP.bore, 0],
  [LIP.outer, 0],
  [LIP.outer, LIP.length - 0.4],
  [LIP.outer - 0.4, LIP.length],
  [LIP.bore, LIP.length],
  [LIP.bore, 0],
];

/** Flat roof, flat front slope and a straight lower edge standing about two
 * units proud of the artist's dome. */
function roofPlate(middle: number, part: AddPart): void {
  const [roof, shoulder, back] = [82, 80.5, -4.2];
  const edge = { y: 6.3, z: 74.4 };
  // [half width, y, z]
  const rows = [
    [2.1, back, roof],
    [2.1, 0.6, roof],
    [3.2, back, shoulder],
    [3.2, 1.2, shoulder],
    [3, edge.y, edge.z],
    [3, edge.y, edge.z + 1.3],
    [2.5, 1.5, edge.z - 0.6],
  ];
  pairs(part)(
    'shoulder-plate',
    hull(
      rows.flatMap(([half, y, z]): Vec3[] => [
        [middle - half, y, z],
        [middle + half, y, z],
      ]),
    ),
  );
}

export function shoulders(print: IPrintShells, part: AddPart): void {
  eachSide((s, tag) => {
    const limbs = s > 0 ? print.right : print.left;
    const { pauldron, shoulder } = limbs;
    part('pauldron' + tag, pauldron);
    part('shoulder' + tag, shoulder);
    // The gallery takes away the shells whose middle lies outside the shoulder
    // plane. The inner jets lie inside it, so every jet is welded to the block
    // and the block tied to the pauldron.
    addStruts(
      part,
      'shoulder-tie' + tag,
      tie(shoulder, pauldron),
      shoulder,
      pauldron,
    );
    for (const name of JETS) {
      const tube = limbs[name];
      const rear = tubeEnd(name + tag, tube, [0, -1, 0], STRAIGHT);
      const origin = rear.tip;
      const axis = mul(rear.axis, -1);
      fitTube(part, [name, tag], {
        tube,
        cut: [add(origin, mul(axis, LIP.tubeEnd)), mul(axis, -1)],
        parent: shoulder,
        root: { count: 3, reach: 6, apart: 1.5, thicken: inward },
        end: {
          name: 'lip',
          mesh: facePart(origin, axis, lathe(LIP_PROFILE, 8)),
        },
        rim: {
          count: 4,
          reach: 3.8,
          apart: 1,
          thicken: towardAxis(origin, axis),
        },
      });
    }
  });
  const [middle] = middleOf(print.right.pauldron);
  roofPlate(middle, part);
  // A hub between the jets, square on the round back of the shoulder block.
  const at: Vec3 = [middle, -9, 76.2];
  const [, out] = backSlope(print.right.shoulder, middle, [75.6, 76.8]);
  pairs(part)(
    'shoulder-hub',
    facePart(sub(at, mul(out, 1.3)), out, disc(3, 3.4)),
  );
}
