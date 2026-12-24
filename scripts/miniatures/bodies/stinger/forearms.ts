/**
 * The Stinger's forearms: the artist's, trimmed, with a gun housing on each,
 * the stock STG-3R guns and clean ends on the two tubes beside each forearm.
 */
import {
  add,
  cross,
  dot,
  mul,
  sub,
  unit,
  type AddPart,
  type Mesh,
  type Vec3,
} from '../mesh';
import {
  keepBehind,
  mergeNear,
  planeCut,
  tubeEnd,
  type ITubeEnd,
} from '../printCut';
import { barrel, eachSide, mirrorX, pairs } from '../shapes';
import { hull, place } from '../solids';
import { fitTube, inward, towardAxis } from './links';
import { blindTube, loft, octagon, polygon } from './parts';
import { type IPrintShells } from './print';

/** What lies above this plane, ahead of the elbow, makes room for the gun
 * housing. */
const TRIM = planeCut([0, 0.35, 0.94], 56.2);

/** The two tubes of the artist's beside each forearm, and two depths below
 * their slanted tips between which they are straight. */
const TUBES = ['tubeUpper', 'tubeLower'] as const;
const STRAIGHT = [7, 13] as const;

/** Our own end piece: radii, and how far its corners lie below the artist's
 * tip, along the axis. `cut` is where the artist's tube is cut short inside
 * it. Its face slants the same way as the artist's, but less. */
const END = {
  r: 2.2,
  bore: 1.4,
  start: 14.4,
  full: 12,
  cut: 11,
  floor: 4.3,
  face: 3.1,
  slant: 2.9,
};

/** A closed six-sided end with a slanted face and a recess in it: the open end
 * of the artist's tube folds on the board model. */
function endPiece(tube: Mesh, { tip, axis }: ITubeEnd): Mesh {
  // The long side of the slant is where the artist's tube reaches farthest.
  const far = tube
    .flat()
    .reduce((a, b) => (dot(b, axis) > dot(a, axis) ? b : a));
  const long = unit(sub(far, tip));
  const across = cross(axis, long);
  const loop = (r: number, below: number, slant: number): Vec3[] =>
    polygon(6, r, 0.5).map(([c, s]) =>
      add(
        add(tip, mul(axis, (slant * c) / END.r - below)),
        add(mul(long, c), mul(across, s)),
      ),
    );
  return loft([
    loop(END.r - 1, END.start, 0),
    loop(END.r, END.full, 0),
    loop(END.r, END.face, END.slant),
    loop(END.bore, END.face, END.slant),
    loop(END.bore, END.floor, END.slant),
  ]);
}

/** Gun housing on each forearm behind the wrist, so that the seats move with
 * the forearm. Right: a laser over a machine gun, far enough apart that neither
 * seat limits the other. Left: one gun, level with the right laser. */
const POD = { x: 25, front: 7.5, back: -2.5, half: 2.35 };
const HIGH = 67.6;
const LOW = 60;
const ROOF = HIGH + 3.2;

/** A chamfered face, then a roof that drops toward the elbow. No wider than the
 * housing's paint box: a face split there cracks the board model where the
 * gallery cuts the arm. */
function housing(): Mesh {
  const section = (y: number, z0: number, z1: number, half: number): Vec3[] =>
    [-1, 1].flatMap((s): Vec3[] => [
      [POD.x + s * half, y, z0 + 0.9],
      [POD.x + s * (half - 0.9), y, z0],
      [POD.x + s * half, y, z1 - 0.9],
      [POD.x + s * (half - 0.9), y, z1],
    ]);
  return hull([
    ...section(POD.front, LOW - 2.8, ROOF - 0.6, POD.half - 0.2),
    ...section(POD.front - 1, LOW - 3.3, ROOF, POD.half),
    ...section(POD.front - 4.5, LOW - 3.5, ROOF, POD.half),
    ...section(POD.back, LOW - 1.5, HIGH - 2.1, POD.half - 0.35),
  ]);
}

function guns(part: AddPart): void {
  pairs(part)('gun-housing', housing());
  // A shallow pan with a floor of its own, just proud of the housing: over a
  // bare ring's bore the board model leaves one wall that catches the light.
  const port = (z: number): Mesh =>
    place(blindTube(octagon(2.3, 0.5), 1.2, 1.65, 0.75), {
      at: [POD.x, POD.front - 0.5, z],
    });
  part('port-right-upper', port(HIGH));
  part('port-right-lower', port(LOW));
  part('port-left', mirrorX(port(HIGH)));
  // The stock guns, each a shell of its own that the gallery can lift out.
  // With twenty sides the two on level seats swap bore sizes between the board
  // and the studio model, and thin out.
  const gun = (r: number, length: number, segs: number, z: number): Mesh =>
    place(barrel(r, length, 1.45, 0.55, segs), {
      at: [POD.x, POD.front - 1.5, z],
    });
  const [laser, machineGun] = [1.15, 0.95];
  part('WEAPON-medium-laser', gun(laser, 11, 16, HIGH));
  part('WEAPON-machine-gun-right', gun(machineGun, 10, 20, LOW));
  part('WEAPON-machine-gun-left', mirrorX(gun(machineGun, 10.5, 16, HIGH)));
}

export function forearms(print: IPrintShells, part: AddPart): void {
  eachSide((s, tag) => {
    const limbs = s > 0 ? print.right : print.left;
    // Without the slivers in the artist's wrist grooves: they fold into a black
    // slit on the board model.
    const forearm = mergeNear(keepBehind(limbs.forearm, ...TRIM), 0.02);
    part('forearm' + tag, forearm);
    for (const name of TUBES) {
      const tube = limbs[name];
      const end = tubeEnd(name + tag, tube, [0, -1, 0.5], STRAIGHT);
      const { tip, axis } = end;
      fitTube(part, [name, tag], {
        tube,
        cut: [add(tip, mul(axis, -END.cut)), axis],
        // A separate tube that points forward counts as a gun. Joined to the
        // forearm it does not.
        parent: forearm,
        root: { count: 5, reach: 10, apart: 1.5, thicken: inward },
        end: { name: 'end', mesh: endPiece(tube, end) },
        rim: { count: 4, reach: 6, apart: 1, thicken: towardAxis(tip, axis) },
      });
    }
  });
  guns(part);
}
