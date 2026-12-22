/**
 * Keep the gripping fingers, pommel and blade in the artist's pose.
 * Match wrist balls in a common elbow frame, without rolling the sword
 * to follow the clenched fingers on a different print.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Quaternion, Triangle, Vector3 } from 'three';

import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  composeFrames,
  frameErrors,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldTool } from './heldTool';

import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { barrelFaces } from './barrelAxis';
import { section } from './barrelSections';
import { selectsExactly } from './cutsShell';
import { envelope, supportedHand } from './repairArm';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import {
  fragmentTree,
  matchingShell,
  shellTree,
  shellWitness,
  span,
  witnessedShell,
} from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { continuousToolClearance } from './toolClearance';
import { clearsLegs, inToolHand } from './toolGrip';

type Body = IHeldTool['body'];
type Shell = IStripMesh['shells'][number];
type Arm = readonly [wrist: number, elbow: number, cuff: number, palm: number];

/** Original upper shell ordinals are landmarks on these verified prints
 * only. A strip or repair can renumber them, especially the Shin fingertip. */
export const swordPoses = [
  {
    carrier: 'beowulf-beo-12',
    donor: 'beowulf-beo-14',
    from: [17, 19, 20, 18],
    to: [35, 11, 12, 36],
    handCount: 7,
    split: false,
  },
  {
    carrier: 'hatamoto-chi-htm-26t',
    donor: 'hatamoto-chi-htm-28t-shin',
    from: [89, 87, 88, 90],
    to: [105, 100, 101, 102],
    handCount: 30,
    split: true,
  },
] as const;
type Pose = (typeof swordPoses)[number];

function measure(mesh: IStripMesh, shell: Shell) {
  const center = new Vector3(),
    v = new Vector3(),
    face = new Triangle();
  let area = 0;
  for (const points of barrelFaces(
    mesh,
    { kind: 'shell', shell: shell.id },
    1,
  )) {
    const weight = face.set(...points).getArea();
    area += weight;
    center.addScaledVector(face.getMidpoint(v), weight);
  }
  if (area > 0) return { area, center: center.divideScalar(area) };
}

function arm(mesh: IStripMesh, ids: Arm) {
  const [wrist, elbow, cuff, palm] = ids.map((id) => mesh.shells[id]);
  if (![wrist, elbow, cuff, palm].every((s) => s?.lo[0] > 0)) return;
  const links = new ShellContacts(mesh);
  const joint = links.neighbors(wrist.id);
  if (
    joint.length !== 2 ||
    !joint.includes(cuff.id) ||
    !joint.includes(palm.id) ||
    !links.neighbors(elbow.id).includes(cuff.id)
  )
    return;
  const ball = measure(mesh, wrist),
    back = measure(mesh, elbow),
    fist = measure(mesh, palm);
  if (!ball || !back || !fist) return;
  const axis = ball.center.clone().sub(back.center),
    length = axis.length();
  if (axis.y <= 0.8 * length || fist.center.y <= ball.center.y) return;
  return { ball, fist, axis: axis.normalize(), length, wrist, cuff, palm };
}

type Joint = NonNullable<ReturnType<typeof arm>>;

/** The hand has several curled, mutually touching fingers. Stop the
 * contact walk at the wrist and cuff. Their original faces must survive. */
function handAt(mesh: IStripMesh, joint: Joint, count: number) {
  const [wrist, cuff, palm] = [joint.wrist, joint.cuff, joint.palm].map((s) =>
    witnessedShell(mesh, shellWitness(s)),
  );
  if (!wrist || !cuff || !palm) return;
  const links = new ShellContacts(mesh),
    parts = new Set([palm]);
  if (!links.neighbors(wrist.id).includes(palm.id)) return;
  for (const s of parts) {
    if (parts.size > count || s.lo[0] <= 0) return;
    for (const id of links.neighbors(s.id))
      if (id !== wrist.id && id !== cuff.id) parts.add(mesh.shells[id]);
  }
  if (parts.size !== count) return;
  const hand = [...parts],
    edit = new StripEdits(mesh);
  if (edit.remove(hand.flatMap((s) => s.triangles)))
    return { hand, palm, edit };
}

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1);

/** There is exactly one long blade in front of the raised right arm.
 * Beowulf has a separate hilt. Shin's pommel continues below the waist
 * cut and must meet the shaft there without touching another lower part. */
function extract(raw: Body, mesh: IStripMesh, arm: Joint, pose: Pose) {
  const { height } = galleryBounds(raw),
    lower = stripMesh(raw, G.Lower);
  const candidates = mesh.shells.filter(
    (s) => s.lo[0] > 0 && s.lo[1] > 0 && span(s, 2) > height * 0.4,
  );
  if (candidates.length !== 1) return;
  const [blade] = candidates,
    neighbors = new ShellContacts(mesh).neighbors(blade.id);
  const hilt = pose.split
    ? blade
    : neighbors.length === 1
      ? mesh.shells[neighbors[0]]
      : undefined;
  if (!hilt || !crosses(shellTree(mesh, hilt.id), shellTree(mesh, arm.palm.id)))
    return;
  const pieces = pose.split ? [blade] : [blade, hilt],
    upper = new StripEdits(mesh),
    bottom = new StripEdits(lower);
  if (!upper.remove(pieces.flatMap((s) => s.triangles))) return;
  let shaft: number | undefined;
  if (pose.split) {
    const tree = shellTree(mesh, blade.id);
    const ends = lower.shells.filter(
      (s) => s.hi[2] === blade.lo[2] && crosses(tree, shellTree(lower, s.id)),
    );
    if (
      ends.length !== 1 ||
      new ShellContacts(lower).neighbors(ends[0].id).length ||
      !bottom.remove(ends[0].triangles)
    )
      return;
    shaft = ends[0].id;
  }
  const tool = merge([
    ...upper.removed(raw),
    ...bottom.removed(raw).map((s) => ({ ...s, group: G.Upper })),
  ]);
  const body = bottom.apply(upper.apply(raw)),
    bare = stripMesh(body, G.Upper),
    parts = handAt(bare, arm, pose.handCount);
  if (!parts) return;
  const hits = contactPoints(meshTree(tool), fragmentTree(bare, parts.hand));
  if (!hits.length) return;
  const center = new Box3().setFromPoints(hits).getCenter(new Vector3());
  const faces = barrelFaces(mesh, { kind: 'shell', shell: hilt.id }, 1);
  const sample = (z: number) => {
    const slice = section(faces, Z, z, X, Y);
    return slice && new Vector3(slice.x, slice.z, z);
  };
  // Measure the shaft through the finger band. The wrist fixes the roll
  // even when the blade is straight and its tip gives no transverse axis.
  const low = sample(hilt.lo[2] + height * 0.02),
    high = sample(center.z + height * 0.012);
  if (!low || !high) return;
  const up = high.sub(low).normalize();
  if (up.z < 0.65) return;
  const origin = low.addScaledVector(up, (center.z - low.z) / up.z);
  const forward = origin.clone().sub(arm.ball.center);
  forward.addScaledVector(up, -forward.dot(up)).normalize();
  const grip: IFrame = {
    origin: origin.toArray(),
    up: up.toArray(),
    forward: forward.toArray(),
    scale: 1,
  };
  if (frameErrors(grip).length || !inToolHand(bare, parts, tool, grip)) return;
  const handShells = parts.hand.map(
    (s) => witnessedShell(mesh, shellWitness(s))?.id,
  );
  if (!handShells.every((id): id is number => id !== undefined)) return;
  return {
    hand: parts.edit.removed(body),
    handShells,
    tool,
    grip,
    shells: pieces.map((s) => s.id),
    shaft,
  };
}

interface IRegisteredSword {
  readonly to: Joint;
  readonly palm: Shell;
  readonly hand: Body;
  readonly tool: Body;
  readonly original: NonNullable<ReturnType<typeof extract>>;
  readonly handCut: ISectionCut;
  readonly evidence: {
    readonly sourceToFit: IFrame;
    readonly grip: IFrame;
    readonly sourceGrip: IFrame;
    readonly shells: readonly number[];
    readonly shaft?: number;
    readonly handShells: readonly number[];
    readonly handHash: string;
    readonly bladeHash: string;
    readonly originalHash: string;
    readonly originalHandHash: string;
  };
}

/** A single uniform scale must agree with the wrist ball's area and
 * the measured elbow distance, independently of the palm's surface. */
export function registerSwordHand(
  carrier: Body,
  donor: Body,
  pose: Pose,
): IRegisteredSword | undefined {
  const raw = stripMesh(donor, G.Upper),
    from = arm(raw, pose.from),
    to = arm(stripMesh(carrier, G.Upper), pose.to);
  if (!from || !to) return;
  const original = extract(donor, raw, from, pose);
  if (!original) return;
  const scale = Math.sqrt(to.fist.area / from.fist.area);
  if (
    Math.abs((scale * from.length) / to.length - 1) > 0.01 ||
    Math.abs(scale / Math.sqrt(to.ball.area / from.ball.area) - 1) > 0.01
  )
    return;
  const rotation = new Quaternion().setFromUnitVectors(from.axis, to.axis);
  const sourceToFit: IFrame = {
    scale,
    origin: to.ball.center
      .clone()
      .sub(
        from.ball.center
          .clone()
          .applyQuaternion(rotation)
          .multiplyScalar(scale),
      )
      .toArray(),
    up: Z.clone().applyQuaternion(rotation).toArray(),
    forward: Y.clone().applyQuaternion(rotation).toArray(),
  };
  const grip = { ...composeFrames(sourceToFit, original.grip), scale: 1 };
  if (frameErrors(sourceToFit).length || frameErrors(grip).length) return;
  const hand = transformByFrame(original.hand, sourceToFit),
    tool = transformByFrame(original.tool, sourceToFit);
  const oldPalm = witnessedShell(
    stripMesh(original.hand, G.Upper),
    shellWitness(from.palm),
  );
  const transformed = stripMesh(hand, G.Upper);
  const palm = oldPalm && matchingShell(transformed, oldPalm);
  if (!palm) return;
  const center = measure(transformed, palm)?.center;
  if (!center) return;
  const y = (to.ball.center.y + center.y) / 2;
  const handCut: ISectionCut = {
    group: G.Upper,
    section: S.RIGHT_HAND,
    mode: Mode.REMOVE_SHELLS,
    plane: { point: [0, y, 0], normal: [0, 1, 0] },
    bounds: envelope(transformed.shells),
  };
  return {
    to,
    palm,
    hand,
    tool,
    original,
    handCut,
    evidence: {
      sourceToFit,
      grip,
      sourceGrip: original.grip,
      shells: original.shells,
      ...(original.shaft !== undefined ? { shaft: original.shaft } : {}),
      handShells: original.handShells,
      handHash: surfaceDigest(hand),
      bladeHash: surfaceDigest(tool),
      originalHash: surfaceDigest(original.tool),
      originalHandHash: surfaceDigest(original.hand),
    },
  };
}

interface ISwordHandFit {
  readonly body: Body;
  readonly continuousGap: number;
  readonly handCut: ISectionCut;
  readonly removed: readonly ReturnType<typeof shellWitness>[];
}

export function replaceSwordHand(
  bare: Body,
  registered: IRegisteredSword,
): ISwordHandFit | undefined {
  const { to, palm, hand, tool, evidence } = registered;
  const previous = handAt(
    stripMesh(bare, G.Upper),
    to,
    evidence.handShells.length,
  );
  if (!previous) return;
  const rest = previous.edit.apply(bare),
    body = merge([...rest, ...hand]),
    mesh = stripMesh(body, G.Upper);
  const parts = handAt(mesh, { ...to, palm }, previous.hand.length);
  const wrist = witnessedShell(mesh, shellWitness(to.wrist)),
    cuff = witnessedShell(mesh, shellWitness(to.cuff));
  if (
    !parts ||
    !wrist ||
    !cuff ||
    !supportedHand(mesh, parts.hand, [wrist, cuff], body, 0) ||
    !inToolHand(mesh, parts, tool, evidence.grip)
  )
    return;
  const complete = [...hand, ...tool],
    continuousGap = continuousToolClearance(rest, complete);
  if (!(continuousGap > 0) || !clearsLegs(rest, complete)) return;
  const { handCut } = registered;
  if (!selectsExactly(body, mesh, handCut, parts.hand)) return;
  return {
    body,
    continuousGap,
    handCut,
    removed: previous.hand.map(shellWitness),
  };
}
