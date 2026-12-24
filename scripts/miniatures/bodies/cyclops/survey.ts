/**
 * What the build reads off the downloaded print. No middle, size, direction,
 * slant or face of the artist's is written down: each is measured here, and
 * the hints only say roughly where to look. Most parts then stand at these
 * measurements, moved by amounts of our own; the places we chose ourselves
 * are typed in limbs.ts, torso.ts, outline.ts and index.ts.
 */
import { areaVector, weldCorners } from '../measure';
import {
  add,
  cross,
  dot,
  mapVertices,
  mul,
  sub,
  unit,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import { mirrorX } from '../shapes';
import { LEAN_Z } from './outline';
import { type IPrintShells } from './print';
import {
  circleCentre,
  faceAt,
  section,
  span,
  type IFace,
  type IFaceHint,
  type ISpan,
} from './probe';

/** Faces of the torso, head and pelvis: the right side and the middle. */
export const BODY_HINTS = {
  sideFront: { toward: [0, 1, 0], near: [14, 16, 74] },
  sideBrow: { toward: [0, 0.6, 0.8], near: [14, 14, 79] },
  sideBottom: { toward: [0, 0.3, -1], near: [14, 13, 61] },
  sideOuter: { toward: [0.9, 0.4, 0], near: [18, 13, 70] },
  sideInner: { toward: [-0.9, 0.4, 0], near: [10, 13, 70] },
  sideOuterTop: { toward: [0.7, 0.5, 0.5], near: [18, 14, 78] },
  sideInnerTop: { toward: [-0.7, 0.5, 0.5], near: [10, 14, 78] },
  podGap: { toward: [0, 0, -1], near: [7, 14, 70] },
  lowerFront: { toward: [0, 1, 0], near: [0, 17, 66] },
  lowerSide: { toward: [0.8, 0.6, 0], near: [7, 15, 66] },
  lowerBottom: { toward: [0, 0.3, -1], near: [0, 15, 62] },
  upperFront: { toward: [0, 1, 0], near: [0, 18, 73] },
  upperSide: { toward: [0.8, 0.6, 0], near: [7, 15, 73] },
  upperBrow: { toward: [0, 0.7, 0.7], near: [0, 15, 79] },
  upperCorner: { toward: [0.5, 0.7, 0.5], near: [6, 15, 78] },
  deck: { toward: [0, 0, 1], near: [14, 8, 81] },
  roof: { toward: [0, 0, 1], near: [13, -8, 87] },
  neckTop: { toward: [0, 0, 1], near: [0, 2, 89] },
  visor: { toward: [0, 1, 0], near: [7, 11, 90] },
  codFront: { toward: [0, 0.9, -0.4], near: [0, 13, 50] },
  codBack: { toward: [0, -1, 0], near: [5, -9, 51] },
  waistFront: { toward: [0, 1, 0], near: [0, 9, 62] },
  waistBack: { toward: [0, -1, 0], near: [0, -9, 62] },
} satisfies Record<string, IFaceHint>;

/** The right forearm's outer and lower faces, in the body frame: together they
 * give the arm's own axes. */
export const AXIS_HINTS = {
  flank: { toward: [0.9, 0, 0.4], near: [34, 4, 61] },
  belly: { toward: [0.4, -0.4, -0.8], near: [31, 3, 56] },
} satisfies Record<string, IFaceHint>;

/** Faces of the right arm in its own axes: out, forward, up. */
export const ARM_HINTS = {
  flank: { toward: [1, 0, 0], near: [58, -18, 38] },
  belly: { toward: [0, 0, -1], near: [53, -12, 35] },
  top: { toward: [0, 0, 1], near: [53, -7, 44] },
  housing: { toward: [1, 0, 0], near: [61, -7, 39] },
  upper: { toward: [1, 0, 0], near: [58, -20, 43] },
} satisfies Record<string, IFaceHint>;

/** Faces of each leg, x outward, and a point beside its round shin column. */
export const LEG_HINTS = {
  right: {
    outer: { toward: [1, 0, 0], near: [20, 4, 52] },
    shinFront: { toward: [0, 1, 0], near: [14, 17, 22] },
    shield: { toward: [0, 1, -0.2], near: [14, 16, 38] },
    instep: { toward: [0, 0.6, 0.8], near: [14, 18, 6] },
    column: [14, 8, 27],
  },
  left: {
    outer: { toward: [1, 0, 0], near: [20, 4, 52] },
    shinFront: { toward: [0, 0.9, -0.4], near: [14, 3, 20] },
    shield: { toward: [0, 0.8, -0.6], near: [14, 8, 35] },
    instep: { toward: [0, 0.6, 0.8], near: [14, -3, 7] },
    column: [14, -6, 24],
  },
} satisfies Record<string, Record<string, IFaceHint | Vec3>>;

/** Heights at which the legs are cut across to be measured. */
const FOOT_LEVEL = 7;
const THIGH_MIDDLE = 45;
/** Points this far in front of a column's rearmost one still lie on it. */
const COLUMN_BACK = 3;

type Faces<T> = { readonly [K in keyof T]: IFace };

function faces<T extends Record<string, IFaceHint>>(
  mesh: Mesh,
  part: string,
  hints: T,
): Faces<T> {
  return Object.fromEntries(
    Object.entries(hints).map(([name, hint]) => [
      name,
      faceAt(mesh, `${part} ${name} face`, hint),
    ]),
  ) as Faces<T>;
}

export interface IArmFrame {
  /** Out of the forearm's outer face. */
  readonly out: Vec3;
  /** A body point along the arm's axes: out, forward, up. */
  readonly toArm: (p: Vec3) => Vec3;
  readonly fromArm: (p: Vec3) => Vec3;
}

export interface IArm extends IArmFrame {
  readonly faces: Faces<typeof ARM_HINTS>;
}

/** The forearm's axes from the planes of its outer and lower faces. */
export function armFrame(out: Vec3, down: Vec3): IArmFrame {
  const up = unit(sub(mul(down, -1), mul(out, dot(out, mul(down, -1)))));
  const forward = cross(up, out);
  return {
    out,
    toArm: (p) => [dot(out, p), dot(forward, p), dot(up, p)],
    fromArm: ([s, f, u]) => add(mul(out, s), add(mul(forward, f), mul(up, u))),
  };
}

function armOf(print: Mesh): IArm {
  const { flank, belly } = faces(print, 'arm', AXIS_HINTS);
  const frame = armFrame(flank.plane[0], belly.plane[0]);
  return {
    ...frame,
    faces: faces(mapVertices(print, frame.toArm), 'forearm', ARM_HINTS),
  };
}

/** One leg, x outward from the body's centre. */
export interface ILegSurvey {
  readonly outer: IFace;
  readonly shield: IFace;
  readonly instep: IFace;
  /** The leg cut across at the foot and at the middle of the thigh. */
  readonly foot: ISpan;
  readonly middle: ISpan;
  /** How far forward the leg reaches at height z. */
  readonly front: (z: number) => number;
  /** The round shin column's axis at height LEAN_Z, and how far it leans
   * forward in degrees. */
  readonly column: Point2;
  readonly lean: number;
}

/** Where the axis of the round column beside `near` passes height LEAN_Z. The
 * column's back is clear of the armour, so a circle through it finds it. */
export function columnAxis(leg: Mesh, near: Vec3, lean: number): Point2 {
  const angle = (lean * Math.PI) / 180;
  const up: Vec3 = [0, Math.sin(angle), Math.cos(angle)];
  const forward: Vec3 = [0, Math.cos(angle), -Math.sin(angle)];
  const level = dot(up, near);
  const ring = section(leg, [up, level]).map(
    (p): Point2 => [p[0], dot(forward, p)],
  );
  const back = ring.reduce((low, p) => Math.min(low, p[1]), Infinity);
  const [x, f] = circleCentre(ring.filter((p) => p[1] < back + COLUMN_BACK));
  const centre = add(mul(forward, f), mul(up, level));
  return [x, centre[1] + ((LEAN_Z - centre[2]) / up[2]) * up[1]];
}

function legOf(
  print: Mesh,
  leg: Mesh,
  name: string,
  { column, shinFront, ...hints }: (typeof LEG_HINTS)['right' | 'left'],
): ILegSurvey {
  const found = faces(print, `${name} leg`, { shinFront, ...hints });
  const [, ny, nz] = found.shinFront.plane[0];
  const lean = (Math.atan2(-nz, ny) * 180) / Math.PI;
  const at = (z: number): ISpan => span(section(leg, [[0, 0, 1], z]));
  return {
    outer: found.outer,
    shield: found.shield,
    instep: found.instep,
    foot: at(FOOT_LEVEL),
    middle: at(THIGH_MIDDLE),
    front: (z) => at(z).hi[1],
    column: columnAxis(leg, [column[0], column[1], column[2]], lean),
    lean,
  };
}

export interface ISurvey {
  readonly body: Faces<typeof BODY_HINTS>;
  readonly head: ISpan;
  /** The artist's sculpted AC/20, and the tube floors of the sculpted LRM
   * rack, both in front of the side pods. Ours are rebuilt where they were. */
  readonly gun: ISpan;
  readonly launcher: ISpan;
  /** The middles of the right shoulder and hip balls. */
  readonly shoulder: Vec3;
  readonly hip: Vec3;
  readonly arm: IArm;
  readonly legR: ILegSurvey;
  readonly legL: ILegSurvey;
}

/** How far the artist's gun stands out of the right pod's face, at least, and
 * how far the LRM tube floors lie behind the left pod's. */
const PROUD = 2;
const SUNK = 1;

/** The sculpted weapons, found by the right side pod's face: the gun stands in
 * front of it and the launcher's tubes are sunk behind its mirror image. */
function weapons(
  print: Mesh,
  { sideFront, sideBottom, sideBrow }: Faces<typeof BODY_HINTS>,
): Pick<ISurvey, 'gun' | 'launcher'> {
  const front = sideFront.plane[1];
  const inPod = (x: number, z: number): boolean =>
    x > sideFront.lo[0] &&
    x < sideFront.hi[0] &&
    z > sideBottom.mid[2] &&
    z < sideBrow.mid[2];
  const gun = weldCorners(print).points.filter(
    ([x, y, z]) => inPod(x, z) && y > front + PROUD,
  );
  const floors = print.filter(
    (t) =>
      t.every(
        ([x, y, z]) => inPod(-x, z) && Math.abs(y - (front - SUNK)) < 0.5,
      ) && unit(areaVector(t))[1] > 0.999,
  );
  return { gun: span(gun), launcher: span(weldCorners(floors).points) };
}

export function survey(print: Mesh, shells: IPrintShells): ISurvey {
  const body = faces(print, 'body', BODY_HINTS);
  return {
    body,
    ...weapons(print, body),
    head: span(weldCorners(shells.head).points),
    shoulder: span(weldCorners(shells.shoulderBall).points).mid,
    hip: span(weldCorners(shells.hipBall).points).mid,
    arm: armOf(print),
    legR: legOf(print, shells.legR, 'right', LEG_HINTS.right),
    legL: legOf(mirrorX(print), mirrorX(shells.legL), 'left', LEG_HINTS.left),
  };
}
