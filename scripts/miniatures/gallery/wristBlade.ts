/**
 * The Uraeus carries a removable blade below a rail and pivot. Both
 * fittings stay on the forearm when the blade or the hand is removed.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { galleryCutPlan } from './cuts';
import type { IHeldTool, IHeldToolInput } from './heldTool';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IStripResult } from './types';

import { crosses, meshTree } from '../mounts/checks';
import { railFrame } from './bladeRailFrame';
import { selectsExactly } from './cutsShell';
import { heldArmPlan } from './heldArm';
import { envelope, supportedHand } from './repairArm';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { shellTree, span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { continuousToolClearance } from './toolClearance';
import { clearsLegs, pairedGrip } from './toolGrip';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
type Plan = ReturnType<typeof galleryCutPlan>;

function extract(
  input: IHeldToolInput,
  level: MountLevel,
  instanceId: string,
): IHeldTool | undefined {
  const { asset } = input,
    raw = input[level],
    { height, floor } = galleryBounds(raw);
  const mesh = stripMesh(raw, G.Upper);
  const candidates = mesh.shells.filter(
    (s) =>
      s.hi[0] < 0 &&
      s.lo[1] < 0 &&
      s.hi[1] > 0 &&
      s.hi[2] < floor + height / 2 &&
      span(s, 1) > height * 0.2 &&
      span(s, 1) > 3 * span(s, 0) &&
      span(s, 2) < span(s, 1),
  );
  if (candidates.length !== 1) return;
  const [blade] = candidates;
  const supports = new ShellContacts(mesh)
    .neighbors(blade.id)
    .map((n) => mesh.shells[n])
    .sort((a, b) => span(b, 1) - span(a, 1));
  if (supports.length !== 2) return;
  const [rail, pin] = supports;
  if (
    rail.hi[0] >= 0 ||
    pin.hi[0] >= 0 ||
    rail.lo[1] >= blade.lo[1] ||
    rail.hi[1] >= 0 ||
    span(rail, 1) <= span(blade, 1) ||
    span(pin, 1) >= span(blade, 1) / 3 ||
    pin.hi[1] >= rail.hi[1]
  )
    return;
  const grip = railFrame(mesh, blade, rail),
    edits = new StripEdits(mesh);
  if (!grip || !edits.remove(blade.triangles)) return;
  const body = edits.apply(raw),
    tool = edits.removed(raw);
  if (!clearsLegs(body, tool) || continuousToolClearance(body, tool) <= 0)
    return;
  return {
    level,
    body,
    tool,
    grip,
    instanceId,
    shell: blade.id,
    modelId: asset.id,
    inputHash: asset[level].sha256,
    sourceHash: asset.sourceHash,
    equipmentId: 'mediumvibroblade',
    owner: S.LEFT_FOREARM,
    location: L.LEFT_ARM,
  };
}

export function pairedWristBlade(
  input: IHeldToolInput,
  instanceId: string,
): Readonly<Record<MountLevel, IHeldTool>> | undefined {
  if (input.asset.designId !== input.asset.id) return;
  const studio = extract(input, MountLevel.Studio, instanceId);
  const board = studio && extract(input, MountLevel.Board, instanceId);
  return pairedGrip(studio, board, galleryBounds(input.studio).height);
}

/** Follow the housing from the pin to the elbow. The fingers connect
 * through one palm and must have no route to the blade or upper arm. */
function wristParts(
  mesh: IStripMesh,
  held: IHeldTool,
  surfaces: IStripResult['surfaces'],
) {
  const { shells } = mesh,
    links = new ShellContacts(mesh);
  const adjacent = (s: Shell) => links.neighbors(s.id).map((i) => shells[i]);
  const tree = meshTree(held.tool);
  const supports = shells
    .filter((s) => crosses(tree, shellTree(mesh, s.id)))
    .sort((a, b) => span(b, 1) - span(a, 1));
  if (supports.length !== 2) return;
  const [rail, pin] = supports;
  const cuffs = adjacent(pin).filter((s) => s !== rail);
  if (
    cuffs.length !== 1 ||
    !adjacent(rail).includes(pin) ||
    !adjacent(rail).includes(cuffs[0])
  )
    return;
  const [cuff] = cuffs,
    forearm = [rail, pin, cuff];
  const palms = adjacent(rail).filter((s) => !forearm.includes(s));
  if (palms.length !== 1 || !adjacent(cuff).includes(palms[0])) return;
  const [palm] = palms;
  const arm = adjacent(cuff).filter((s) => !forearm.includes(s) && s !== palm);
  if (arm.length !== 1) return;
  const sockets = adjacent(arm[0]).filter((s) => s !== cuff);
  const shoulder = sockets.filter((s) => s.hi[0] < 0);
  if (sockets.length !== 3 || shoulder.length !== 2) return;
  const fingers = new Set([palm]);
  for (const s of fingers)
    for (const part of adjacent(s))
      if (!forearm.includes(part)) fingers.add(part);
  const hand = [...fingers];
  if (
    hand.length !== 9 ||
    !supportedHand(mesh, hand, forearm, surfaces, 0) ||
    [...hand, ...forearm, ...arm, ...shoulder].some(
      (s) =>
        s.hi[0] >= 0 || s.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
  )
    return;
  return { hand, forearm, arm, shoulder };
}

/** Retain the staggered torso's original head, launcher and dorsal gun
 * plan. Replace only the four separable groups on the left arm. */
export function wristBladePlan(
  held: IHeldTool,
  strip: IStripResult,
  geometry: IGalleryGeometry,
  plan: Plan,
): Plan | undefined {
  const { surfaces } = strip,
    mesh = stripMesh(surfaces, G.Upper);
  const parts = wristParts(mesh, held, surfaces);
  if (!parts) return;
  const { hand, forearm, arm, shoulder } = parts;
  const groups = [hand, forearm, arm, shoulder];
  const sections = [
    S.LEFT_HAND,
    S.LEFT_FOREARM,
    S.LEFT_UPPER_ARM,
    S.LEFT_SHOULDER,
  ];
  // The upper arm wraps into the lower third of the shoulder socket.
  // Confirm the entire shell selection on this level before accepting it.
  const wrist = envelope(hand).lo[1],
    socket = Math.min(...shoulder.map((s) => s.lo[2] + span(s, 2) / 3));
  const cuts = groups.map(
    (group, i): ISectionCut => ({
      section: sections[i],
      group: G.Upper,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane:
        i < 2
          ? { point: [0, wrist, 0], normal: [0, i === 0 ? 1 : -1, 0] }
          : { point: [0, 0, socket], normal: [0, 0, i === 2 ? -1 : 1] },
      bounds: envelope(group),
    }),
  );
  const check = createSectionGeometryCheck(surfaces);
  if (
    cuts.some(
      (cut, i) =>
        !selectsExactly(surfaces, mesh, cut, groups[i]) || check(cut).length,
    )
  )
    return;
  return heldArmPlan(surfaces, geometry, cuts, plan, S.LEFT_TORSO);
}
