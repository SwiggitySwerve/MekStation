/**
 * The Cyclops legs and arms. The legs are posed differently (the right leg
 * forward, the left trailing), so each is measured on its own. The arms are
 * mirrored and built on the forearm's own axes.
 */
import { weldCorners } from '../measure';
import {
  mapVertices,
  unit,
  type AddPart,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import { barrel, facePart, pairs, ring } from '../shapes';
import { block, hull, place } from '../solids';
import { THIGH_TOP } from './layout';
import { shin, shoulderGuard } from './outline';
import {
  axleX,
  octagon,
  onPlane,
  plate,
  pocketed,
  rect,
  SIDES,
  type Plane,
} from './parts';
import { type IArm, type ILegSurvey, type ISurvey } from './survey';

/** What we decide about one leg's armour. Everything else comes off the print,
 * and the shifts move our parts from what is measured there. */
interface ILeg {
  readonly shift: {
    /** Outward from the middle of the thigh. */
    readonly x: number;
    /** Outward from the thigh's inner face, for the inner knee hub. */
    readonly hubIn: number;
    /** Inward from the thigh's outer face, for the outer knee hub. */
    readonly hubOut: number;
    /** Forward from the middle of the foot, for the ankle. */
    readonly ankle: number;
  };
  readonly cap: { w: number; d: number; y: number };
  readonly guard: Point2;
  /** The plate on the front of the thigh: its middle height and length. */
  readonly long: { z: number; h: number };
  readonly knee: { y: number; z: number };
  readonly kneeShift: number;
}

const RIGHT_LEG: ILeg = {
  shift: { x: 0.2, hubIn: 0, hubOut: 0.6, ankle: -0.1 },
  cap: { w: 10.8, d: 11.6, y: 2.8 },
  guard: [5.6, 51.6],
  long: { z: 50.2, h: 13.6 },
  knee: { y: 8, z: 31.6 },
  kneeShift: 0,
};
const LEFT_LEG: ILeg = {
  shift: { x: 0, hubIn: -0.2, hubOut: 0.75, ankle: 1.55 },
  cap: { w: 11.2, d: 12.4, y: 2.5 },
  guard: [3.9, 52.4],
  long: { z: 48.5, h: 15.6 },
  knee: { y: 1.4, z: 31.4 },
  kneeShift: 1.4,
};

function leg(
  add: AddPart,
  name: string,
  side: 1 | -1,
  g: ILeg,
  found: ILegSurvey,
): void {
  const X = (v: number): number => side * v;
  /** A face measured with x outward, in the body. */
  const inBody = ([[x, y, z], d]: Plane): Plane => [[X(x), y, z], d];
  const thigh = found.middle.mid[0] + g.shift.x;
  const outer = found.outer.plane[1];
  const footX = found.foot.mid[0];
  const ankle = found.foot.mid[1] + g.shift.ankle;
  // One clean domed cover over the trimmed thigh: the hip top that shows when
  // a side torso is gone.
  const dome = [
    [THIGH_TOP - 0.8, 1],
    [THIGH_TOP + 0.6, 1],
    [THIGH_TOP + 2.4, 0.6],
  ].flatMap(([z, k]) =>
    octagon(-g.cap.w / 2, g.cap.w / 2, -g.cap.d / 2, g.cap.d / 2, 3.1).map(
      ([u, v]): Vec3 => [X(thigh) + u * k, g.cap.y + v * k, z],
    ),
  );
  add(`${name} hip cap`, hull(dome));
  // A pointed shield with a louvre recess on the outer face of the thigh.
  const [guard, shield] = [1.35, 1.25];
  add(
    `${name} hip guard`,
    facePart(
      [X(outer), g.guard[0], g.guard[1]],
      [side, 0, 0],
      pocketed(
        plate(
          [
            [-4.4, -1.6],
            [-2.2, -5.4],
            [2.2, -5.4],
            [4.4, -1.6],
            [4.4, 4.8],
            [-4.4, 4.8],
          ],
          guard,
          0.45,
          0.8,
        ),
        guard,
        rect(-2.7, 2.7, 0.3, 2.4),
        0.45,
      ),
    ),
  );
  const face = inBody(found.shield.plane);
  add(
    `${name} thigh shield`,
    facePart(
      onPlane(face, [X(thigh), 0, found.shield.mid[2] + 0.15], 1),
      face[0],
      pocketed(
        plate(
          [
            [-3.6, -1],
            [0, -4],
            [3.6, -1],
            [3.6, 3.4],
            [-3.6, 3.4],
          ],
          shield,
          0.45,
          0.8,
        ),
        shield,
        rect(-2.1, 2.1, 0.2, 1.8),
        0.45,
      ),
    ),
  );
  // The plate runs from the front of the thigh at its foot to the front at its
  // head, so it lies along whatever the thigh does between.
  const h = g.long.h / 2;
  const [low, high] = [g.long.z - h, g.long.z + h].map(found.front);
  add(
    `${name} thigh plate`,
    facePart(
      [X(thigh), (low + high) / 2, g.long.z],
      unit([0, g.long.h, low - high]),
      plate(
        [
          [-2.6, -h],
          [2.6, -h],
          [3.2, -h + 0.9],
          [4.1, h - 1.2],
          [3, h],
          [-3, h],
          [-4.1, h - 1.2],
          [-3.2, -h + 0.9],
        ],
        1.2,
        0.6,
        1.4,
      ),
    ),
  );
  const hubIn = found.middle.lo[0] + g.shift.hubIn;
  const hubOut = outer - g.shift.hubOut;
  add(
    `${name} knee hub in`,
    axleX(2.6, X(hubIn), X(hubIn + 1.6), g.knee.y, g.knee.z),
  );
  add(
    `${name} knee hub out`,
    axleX(2.9, X(hubOut), X(hubOut - 1.6), g.knee.y, g.knee.z),
  );
  const [x, y] = found.column;
  const column = { x, y, lean: found.lean, kneeShift: g.kneeShift };
  for (const [label, mesh] of shin({ side, ...column }))
    add(`${name} ${label}`, mesh);
  add(
    `${name} ankle axle`,
    axleX(2.15, X(footX - 5.15), X(footX + 5.05), ankle, 7.15),
  );
  const top = inBody(found.instep.plane);
  add(
    `${name} instep`,
    facePart(
      onPlane(top, [X(footX), found.instep.mid[1], 0], 2),
      top[0],
      plate(octagon(-2.6, 2.6, -1.7, 1.9, 0.7), 0.95, 0.35),
    ),
  );
  const toeY = ankle + 12.7;
  // Toes and heel stand on the ground: each is centred at half its height.
  const [toeHigh, heelHigh] = [3.3, 3.6];
  for (const [i, x] of [footX - 2.7, footX + 2.75].entries()) {
    add(
      `${name} toe ${i}`,
      place(block(4.3, 5.6, toeHigh, 0.9, { top: 0.72, front: 0.62 }), {
        at: [X(x), toeY, toeHigh / 2],
      }),
    );
    add(
      `${name} toe joint ${i}`,
      axleX(1.35, X(x - 1.7), X(x + 1.7), toeY - 2.5, 3.2),
    );
  }
  add(
    `${name} heel`,
    place(block(5.4, 3.8, heelHigh, 1.1, { top: 0.7 }), {
      at: [X(footX), ankle - 12.3, heelHigh / 2],
    }),
  );
}

export function legs({ legR, legL }: ISurvey, add: AddPart): void {
  leg(add, 'right leg', 1, RIGHT_LEG, legR);
  leg(add, 'left leg', -1, LEFT_LEG, legL);
}

/** Press the sculpted muzzle flush on both arms, which leaves each housing as a
 * finished port for a separate barrel. Returns the port's depth along the
 * forearm. */
export function flushMuzzles(
  armR: Mesh,
  armL: Mesh,
  { toArm, fromArm, faces }: IArm,
): { armR: Mesh; armL: Mesh; face: number } {
  const { flank, housing } = faces;
  // The disc welded on the laser housing: what stands out past the forearm's
  // flank, from the housing's front face on.
  const inMuzzle = (q: Vec3): boolean =>
    q[0] > flank.plane[1] + 0.05 &&
    q[1] > housing.hi[1] - 0.08 &&
    Math.abs(q[2] - housing.mid[2]) < 2.1;
  const muzzleOf = (mesh: Mesh, side: 1 | -1, name: string): Vec3[] => {
    const found = weldCorners(mesh)
      .points.map((p) => toArm([side * p[0], p[1], p[2]]))
      .filter(inMuzzle);
    if (!found.length)
      throw Error(`Cyclops print: no muzzle on the ${name} arm`);
    return found;
  };
  const muzzle = muzzleOf(armR, 1, 'right');
  muzzleOf(armL, -1, 'left');
  const face = Math.min(...muzzle.map((q) => q[1]));
  if (face > housing.hi[1] + 0.1)
    throw Error('Cyclops print: laser face not found at ' + face);
  const flush = (mesh: Mesh, side: 1 | -1): Mesh =>
    mapVertices(mesh, (p) => {
      const q = toArm([side * p[0], p[1], p[2]]);
      if (!inMuzzle(q)) return p;
      const w = fromArm([q[0], face, q[2]]);
      return [side * w[0], w[1], w[2]];
    });
  return { armR: flush(armR, 1), armL: flush(armL, -1), face };
}

/** Lasers, forearm plating and shoulder guards, on both arms. The forearm
 * parts stand on its measured faces: s out, f forward, u up. */
export function arms(
  { out, fromArm, faces }: IArm,
  add: AddPart,
  face: number,
): void {
  const { flank, belly, top, housing, upper } = faces;
  const pair = pairs(add, SIDES);
  const forearm = (name: string, mesh: Mesh): void =>
    pair(name, mapVertices(mesh, fromArm));
  // Medium laser: a stubby emitter in a bezel on the housing face, halfway
  // from the forearm's flank to the housing's outer face.
  const port = {
    s: (flank.plane[1] + housing.plane[1]) / 2,
    u: housing.mid[2],
  };
  forearm(
    'WEAPON-arm laser',
    place(barrel(1.2, 7.4, 1.3, 0.6, 16), {
      at: [port.s, face - 0.55, port.u],
    }),
  );
  forearm(
    'laser bezel',
    place(ring(1.8, 2.5, 1.1, 0.3, 8), {
      at: [port.s, face - 0.45, port.u],
    }),
  );
  const lay = (
    outline: Point2[],
    thick: number,
    bevel: number,
    at: Vec3,
    rot: Vec3,
  ): Mesh => place(plate(outline, thick, bevel), { at, rot });
  const high = top.plane[1];
  const over: Vec3 = [top.mid[0] + 0.25, top.mid[1] - 0.5, high];
  forearm(
    'forearm top',
    lay(octagon(-2.8, 2.8, -6.2, 6, 1.6), 1.2, 0.5, over, [90, 0, 0]),
  );
  forearm(
    'forearm top hatch',
    lay(
      octagon(-2.3, 2.3, -2.2, 2, 0.8),
      0.9,
      0.35,
      [over[0], over[1], over[2] + 1.05],
      [90, 0, 0],
    ),
  );
  forearm(
    'forearm belly',
    lay(
      octagon(-2.9, 2.9, -7.5, 7.5, 1.5),
      1.1,
      0.5,
      [belly.mid[0] + 0.15, belly.mid[1] + 0.3, belly.mid[2]],
      [-90, 0, 0],
    ),
  );
  forearm(
    'forearm flank',
    lay(
      octagon(-4.4, 4.4, -2.9, 2.9, 1.2),
      1,
      0.45,
      [flank.plane[1], flank.lo[1] + 5, flank.mid[2] - 0.1],
      [0, 0, -90],
    ),
  );
  forearm(
    'wrist cuff',
    place(block(9.2, 1.8, 10.4, 0.8), {
      at: [belly.mid[0] + 0.7, face, port.u],
    }),
  );
  forearm(
    'elbow cop',
    axleX(
      3.1,
      belly.mid[0] - 3.75,
      flank.plane[1] + 0.85,
      flank.lo[1] + 5.85,
      high - 0.9,
    ),
  );
  // A heavy guard over the upper arm, which leaves with the arm.
  for (const [name, mesh] of shoulderGuard()) pair(name, mesh);
  const along = unit([-out[2], 0, out[0]]);
  const [, y, z] = fromArm(upper.mid);
  pair(
    'upper arm band',
    facePart(
      onPlane([out, upper.plane[1]], [0, y, z - 1.25], 0),
      out,
      plate(octagon(-3, 3, -2.2, 2.2, 0.8), 0.9, 0.35),
      along,
    ),
  );
}
