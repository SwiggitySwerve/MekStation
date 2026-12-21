/**
 * On the Storm Raider the shoulder and bicep share a casting. The cuff,
 * palm, finger joints and complete mace each separate at shell boundaries.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IHeldTool, IHeldToolInput } from './heldTool';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IStripResult } from './types';

import { galleryCutPlan } from './cuts';
import { selectsExactly } from './cutsShell';
import { forearmBounds, heldArmPlan } from './heldArm';
import { maceGrip } from './maceGrip';
import { envelope, supportedHand } from './repairArm';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { clearsLegs, inToolHand, pairedGrip } from './toolGrip';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

function maceArm(mesh: IStripMesh, body: IHeldTool['body']) {
  const { shells } = mesh;
  if (!shells.length) return;
  const core = shells.reduce((a, b) =>
    a.triangles.length > b.triangles.length ? a : b,
  );
  if (core.lo[0] >= 0 || core.hi[0] <= 0) return;
  const links = new ShellContacts(mesh);
  const adjacent = (s: Shell) => links.neighbors(s.id).map((i) => shells[i]);
  const roots = adjacent(core).filter((s) => s.lo[0] > 0);
  if (roots.length !== 1) return;
  const [arm] = roots;
  const elbows = adjacent(arm).filter((s) => s !== core);
  if (elbows.length !== 1) return;
  const [forearm] = elbows;
  const palms = adjacent(forearm).filter((s) => s !== arm);
  if (palms.length !== 1) return;
  const [palm] = palms;
  const hand = shells.filter((s) => s.lo[0] > 0 && s !== arm && s !== forearm);
  if (
    !hand.includes(palm) ||
    hand.length < 14 ||
    hand.length > 15 ||
    [arm, forearm, ...hand].some(
      (s) =>
        s.lo[0] <= 0 || s.triangles.some((t) => mesh.protectedFaces.has(t)),
    ) ||
    !supportedHand(mesh, hand, [forearm], body, 0)
  )
    return;
  return { arm, forearm, palm, hand };
}

function extract(
  input: IHeldToolInput,
  level: MountLevel,
  instanceId: string,
): IHeldTool | undefined {
  const raw = input[level],
    { asset } = input;
  const { height } = galleryBounds(raw),
    mesh = stripMesh(raw, G.Upper);
  const links = new ShellContacts(mesh);
  const candidates = mesh.shells.filter(
    (s) =>
      s.lo[0] > 0 &&
      span(s, 1) > height * 0.3 &&
      links.neighbors(s.id).length > 8,
  );
  if (candidates.length !== 1) return;
  const [{ id: shell, triangles }] = candidates;
  const edits = new StripEdits(mesh);
  if (!edits.remove(triangles)) return;
  const tool = edits.removed(raw),
    body = edits.apply(raw);
  const grip = maceGrip(mesh, shell, links.neighbors(shell));
  if (!grip || !clearsLegs(body, tool)) return;
  const bare = stripMesh(body, G.Upper),
    parts = maceArm(bare, body);
  if (!parts || !inToolHand(bare, parts, tool, grip)) return;
  return {
    body,
    tool,
    grip,
    shell,
    level,
    instanceId,
    modelId: asset.id,
    sourceHash: asset.sourceHash,
    inputHash: asset[level].sha256,
    owner: S.RIGHT_HAND,
    location: L.RIGHT_ARM,
    equipmentId: 'mace',
  };
}

export function pairedHeldMace(
  input: IHeldToolInput,
  instanceId: string,
): Readonly<Record<MountLevel, IHeldTool>> | undefined {
  if (input.asset.designId !== input.asset.id) return;
  const studio = extract(input, MountLevel.Studio, instanceId);
  const board = studio && extract(input, MountLevel.Board, instanceId);
  return pairedGrip(studio, board, galleryBounds(input.studio).height);
}

export function heldMacePlan(
  held: IHeldTool,
  strip: IStripResult,
  geometry: IGalleryGeometry,
): ReturnType<typeof galleryCutPlan> | undefined {
  const { surfaces } = strip,
    mesh = stripMesh(surfaces, G.Upper);
  const parts = maceArm(mesh, surfaces);
  if (
    !parts ||
    !inToolHand(mesh, parts, held.tool, held.grip) ||
    !clearsLegs(surfaces, held.tool)
  )
    return;
  const { arm, forearm, hand } = parts;
  const plan = galleryCutPlan(surfaces, geometry);
  const upper = plan.refined.find((c) => c.section === S.RIGHT_UPPER_ARM);
  if (!upper || upper.plane.normal[0] !== 1) return;
  const elbow = forearmBounds(hand, forearm, arm);
  if (!elbow) return;
  const groups = [hand, [forearm], [arm]];
  const boxes = [envelope(hand), elbow, envelope([arm])];
  const cuts = [S.RIGHT_HAND, S.RIGHT_FOREARM, S.RIGHT_UPPER_ARM].map(
    (section, i): ISectionCut => ({
      section,
      group: G.Upper,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: upper.plane,
      bounds: boxes[i],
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
  return heldArmPlan(surfaces, geometry, cuts, plan);
}
