/**
 * Recover a complete sword and turn it rigidly about the measured hilt.
 * Keep its native angle separate from the fit that clears the legs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  composeFrames,
  frameErrors,
  IDENTITY_FRAME,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IHeldTool, IHeldToolInput } from './heldTool';
import type { IGalleryGeometry, IStripResult } from './types';

import { contactPoints, meshTree } from '../mounts/checks';
import { barrelFaces } from './barrelAxis';
import { section } from './barrelSections';
import { galleryCutPlan } from './cuts';
import { heldArmCuts, heldArmPlan } from './heldArm';
import {
  raisedSwordArm,
  raisedSwordCuts,
  takeRaisedSword,
} from './raisedSword';
import { sideSwordArm, takeSideSword } from './sideSword';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { fragmentTree, span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { swordArm, swordTorsoPlan } from './swordArm';
import { continuousToolClearance } from './toolClearance';
import { clearsLegs, inToolHand, pairedGrip } from './toolGrip';

type Body = IHeldTool['body'];

/** Yaw leaves tip and butt heights unchanged. The SH-2P pole needs
 * a pivot toward the inner knuckle to clear the knee between stops. */
function pose(id: string) {
  if (id === 'firestarter-fs9-oe')
    return { raised: true, split: false, degrees: 0 };
  if (id === 'rokurokubi-rk-4t')
    return { side: true, split: false, degrees: 0 };
  if (id === 'shiro-sh-2p') return { split: true, degrees: 31, inward: 0.41 };
  if (id === 'shiro-sh-1v') return { split: false, degrees: 11 };
}

/** The SH-2P was sliced at the waist. Its lower pole meets the blade
 * exactly there and has no other lower neighbors. A different split or
 * a lone rivet must never be left on the body. */
function takeSword(raw: Body, split: boolean) {
  const { height, floor } = galleryBounds(raw);
  const upper = stripMesh(raw, G.Upper),
    lower = stripMesh(raw, G.Lower);
  const blades = upper.shells.filter(
    (s) => s.lo[0] > 0 && span(s, 2) > height * 0.4,
  );
  if (blades.length !== 1) return;
  const [blade] = blades,
    links = new ShellContacts(upper);
  const pins = links
    .neighbors(blade.id)
    .filter((id) => links.neighbors(id).length === 1);
  if (pins.length !== 1) return;
  const [fastener] = pins,
    pin = upper.shells[fastener];
  if ([0, 1, 2].some((i) => span(pin, i) > height * 0.04)) return;
  const top = new StripEdits(upper),
    bottom = new StripEdits(lower);
  if (!top.remove([...blade.triangles, ...pin.triangles])) return;
  let shaft: number | undefined;
  if (split) {
    const parts = lower.shells.filter(
      (s) =>
        s.lo[0] > 0 &&
        s.lo[2] - floor < height * 0.02 &&
        s.hi[2] === blade.lo[2],
    );
    if (
      parts.length !== 1 ||
      new ShellContacts(lower).neighbors(parts[0].id).length ||
      !bottom.remove(parts[0].triangles)
    )
      return;
    shaft = parts[0].id;
  }
  const originalTool = merge([
    ...top.removed(raw),
    ...bottom.removed(raw).map((s) => ({ ...s, group: G.Upper })),
  ]);
  const body = bottom.apply(top.apply(raw));
  return { shell: blade.id, fastener, shaft, body, originalTool };
}

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1);

/** Sample the hilt across X for the side sword or Z for an upright pole.
 * Use a point near the curved blade tip to resolve roll about the shaft. */
function swordFrame(
  original: Body,
  height: number,
  band: Box3,
  side: boolean,
  raised: boolean,
): IFrame | undefined {
  const mesh = stripMesh(original, G.Upper);
  if (band.isEmpty() || mesh.shells.length !== (side || raised ? 1 : 2)) return;
  const blade =
    side || raised
      ? mesh.shells[0]
      : mesh.shells.find((s) => span(s, 2) > height * 0.85);
  if (!blade) return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: blade.id }, 1);
  const point = (at: number) => {
    if (side) {
      const s = section(faces, X, at, Y, Z);
      return s && new Vector3(at, s.x, s.z);
    }
    const s = section(faces, Z, at, X, Y);
    return s && new Vector3(s.x, s.z, at);
  };
  const center = band.getCenter(new Vector3());
  const low = point(
      raised
        ? blade.lo[2] + height * 0.02
        : side
          ? blade.lo[0] + height * 0.024
          : height * 0.1,
    ),
    high = point(
      raised
        ? center.z + height * 0.012
        : side
          ? blade.lo[0] + height * 0.07
          : height * 0.3,
    ),
    tip = point(
      side ? blade.hi[0] - height * 0.012 : blade.hi[2] - height * 0.015,
    );
  if (!low || !high || !tip) return;
  const up = high.sub(low).normalize();
  const axis = side ? 'x' : 'z';
  if (up[axis] < 0.65) return;
  const origin = low.addScaledVector(up, (center[axis] - low[axis]) / up[axis]);
  const forward = tip.sub(origin);
  forward.addScaledVector(up, -forward.dot(up)).normalize();
  const frame = {
    origin: origin.toArray(),
    up: up.toArray(),
    forward: forward.toArray(),
    scale: 1,
  };
  if (!frameErrors(frame).length) return frame;
}

function clearPose(body: Body, tool: Body) {
  return clearsLegs(body, tool) && continuousToolClearance(body, tool) > 0;
}

function fit(
  asset: IHeldToolInput['asset'],
  raw: Body,
  level: MountLevel,
  instanceId: string,
  trial: NonNullable<ReturnType<typeof pose>>,
): IHeldTool | undefined {
  const side = !!trial.side;
  const raised = !!trial.raised;
  const source = raised
    ? takeRaisedSword(raw)
    : side
      ? takeSideSword(raw)
      : takeSword(raw, trial.split);
  if (!source) return;
  const { body, originalTool } = source;
  const { height } = galleryBounds(raw),
    mesh = stripMesh(body, G.Upper);
  const parts = raised
    ? raisedSwordArm(mesh, body, originalTool)
    : (side ? sideSwordArm : swordArm)(mesh, height);
  if (!parts || (trial.degrees && clearsLegs(body, originalTool))) return;
  const hits = contactPoints(
    meshTree(originalTool),
    fragmentTree(mesh, parts.hand),
  );
  const band = new Box3().setFromPoints(hits);
  const frame = swordFrame(originalTool, height, band, side, raised);
  if (!frame) return;
  const adjustment = (trial.degrees * Math.PI) / 180;
  const at = new Vector3(...frame.origin);
  // The simplified fingers span a shorter contact band on the board print.
  if (trial.inward) at.x -= trial.inward * (band.max.z - band.min.z);
  const pivot = { ...IDENTITY_FRAME, origin: at.toArray() };
  const yaw = {
    ...pivot,
    forward: Y.clone().applyAxisAngle(Z, adjustment).toArray(),
  };
  const sourceToFit = adjustment
    ? composeFrames(yaw, invertFrame(pivot))
    : undefined;
  const tool = sourceToFit
      ? transformByFrame(originalTool, sourceToFit)
      : originalTool,
    grip = sourceToFit ? composeFrames(sourceToFit, frame) : frame;
  if (!inToolHand(mesh, parts, tool, grip) || !clearPose(body, tool)) return;
  return {
    ...source,
    level,
    ...(sourceToFit ? { adjustment, sourceToFit } : {}),
    tool,
    grip,
    instanceId,
    modelId: asset.id,
    sourceHash: asset.sourceHash,
    inputHash: asset[level].sha256,
    ...(raised
      ? ({ owner: S.LEFT_HAND, location: L.LEFT_ARM } as const)
      : ({ owner: S.RIGHT_HAND, location: L.RIGHT_ARM } as const)),
    equipmentId: 'sword',
  };
}

/** Replay a single identified sword from its verified original file. */
export function recoverRaisedSword(
  asset: IHeldToolInput['asset'],
  raw: Body,
  level: MountLevel,
  instanceId: string,
): IHeldTool | undefined {
  const trial = pose(asset.id);
  if (
    !trial?.raised ||
    asset.designId !== asset.id ||
    raw.reduce((n, s) => n + s.indices.length / 3, 0) !== asset[level].triangles
  )
    return;
  return fit(asset, raw, level, instanceId, trial);
}

export function pairedSwordGrip(
  input: IHeldToolInput,
  instanceId: string,
  location: L.LEFT_ARM | L.RIGHT_ARM,
): Readonly<Record<MountLevel, IHeldTool>> | undefined {
  const trial = pose(input.asset.id);
  if (
    !trial ||
    input.asset.designId !== input.asset.id ||
    !!trial.raised !== (location === L.LEFT_ARM)
  )
    return;
  const studio = fit(
    input.asset,
    input.studio,
    MountLevel.Studio,
    instanceId,
    trial,
  );
  const board =
    studio &&
    fit(input.asset, input.board, MountLevel.Board, instanceId, trial);
  return pairedGrip(studio, board, galleryBounds(input.studio).height);
}

export function swordGripPlan(
  held: IHeldTool,
  strip: IStripResult,
  geometry: IGalleryGeometry,
): ReturnType<typeof galleryCutPlan> | undefined {
  const { surfaces } = strip;
  const mesh = stripMesh(surfaces, G.Upper);
  const trial = pose(held.modelId);
  if (!trial) return;
  if (trial.raised) {
    if (held.owner !== S.LEFT_HAND || !held.originalTool) return;
    const parts = raisedSwordArm(mesh, surfaces, held.originalTool);
    if (
      !parts ||
      !inToolHand(mesh, parts, held.tool, held.grip) ||
      !clearPose(surfaces, held.tool)
    )
      return;
    const base = galleryCutPlan(surfaces, geometry);
    const cuts = raisedSwordCuts(surfaces, mesh, parts, base.refined);
    if (cuts) return heldArmPlan(surfaces, geometry, cuts, base, S.LEFT_TORSO);
    return;
  }
  const side = !!trial.side;
  const parts = (side ? sideSwordArm : swordArm)(
    mesh,
    galleryBounds(surfaces).height,
  );
  if (
    !parts ||
    !inToolHand(mesh, parts, held.tool, held.grip) ||
    !clearPose(surfaces, held.tool)
  )
    return;
  const cuts = heldArmCuts(surfaces, mesh, parts);
  if (!cuts) return;
  const base = galleryCutPlan(surfaces, geometry);
  const plan = side ? base : swordTorsoPlan(surfaces, base);
  if (plan) return heldArmPlan(surfaces, geometry, cuts, plan);
}
