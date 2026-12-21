/**
 * The tool, palm and wrist ball are separate parts. Follow shell contacts
 * to the core, then verify the exact groups against the runtime selector.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldTool } from './heldTool';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IStripResult } from './types';

import { crosses, meshTree } from '../mounts/checks';
import { galleryCutPlan } from './cuts';
import { heldArmCuts, heldArmPlan } from './heldArm';
import { leftHatchetPlan } from './heldLeftHatchet';
import { heldMacePlan } from './heldMace';
import { retractableBladePlan } from './retractableBladeCuts';
import { stripMesh } from './stripMesh';
import { shellTree } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { swordGripPlan } from './swordGrip';
import { inToolHand } from './toolGrip';
import { underFistCuts } from './underFistCuts';
import { createSectionGeometryCheck, closedCascade } from './verifySections';
import { wristBladePlan } from './wristBlade';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

/** A single palm carries all the fingers and joins the forearm. A
 * separate shoulder can attach to the core or to a side torso plate. */
function heldArm(mesh: IStripMesh, tool: Body) {
  const { shells } = mesh;
  if (!shells.length) return;
  const core = shells.reduce((a, b) =>
    a.triangles.length > b.triangles.length ? a : b,
  );
  if (core.lo[0] >= 0 || core.hi[0] <= 0) return;
  const tree = meshTree(tool);
  const touches = shells.filter(
    (s) =>
      s.lo.every(
        (v, i) =>
          v <= tree.box.max.getComponent(i) &&
          s.hi[i] >= tree.box.min.getComponent(i),
      ) && crosses(tree, shellTree(mesh, s.id)),
  );
  if (touches.length < 2 || touches.includes(core)) return;
  const links = new ShellContacts(mesh);
  const neighbors = (s: Shell) => links.neighbors(s.id).map((i) => shells[i]);
  const reach = (seed: Shell, blocked: readonly Shell[]) => {
    const found = new Set([seed]);
    for (const s of found)
      for (const t of neighbors(s))
        if (t !== core && !blocked.includes(t)) found.add(t);
    return found;
  };
  const trunk = shells.filter((s) => s.lo[0] <= core.hi[0]);
  const outboard = touches.every((s) => !trunk.includes(s))
    ? [...reach(touches[0], trunk)]
    : [];
  const anchors = outboard.filter((s) =>
    neighbors(s).some((t) => trunk.includes(t)),
  );
  // When the elbow and its bearing both meet a side plate under a
  // shoulder guard, the arm has three contacts with the trunk. Following
  // the guard past that plate would also collect the cockpit and back.
  const braced = anchors.length === 3;
  const branch = braced ? outboard : [...reach(touches[0], [])];
  if (
    !touches.every((s) => branch.includes(s)) ||
    branch.some(
      (s) =>
        s.lo[0] <= 0 || s.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
  )
    return;
  const roots = braced
    ? anchors.filter(
        (s) => neighbors(s).filter((t) => trunk.includes(t)).length > 1,
      )
    : branch.filter((s) => neighbors(s).includes(core));
  if (roots.length !== 1) return;
  const [joint] = roots;
  if (touches.includes(joint)) return;
  const proximal = reach(joint, braced ? [...trunk, ...touches] : touches);
  const hand = branch.filter((s) => !proximal.has(s));
  const palms = hand.filter((s) => neighbors(s).some((t) => proximal.has(t)));
  if (palms.length !== 1 || !touches.includes(palms[0])) return;
  const [palm] = palms;
  if (braced) {
    const arm = anchors.filter((s) => s !== joint);
    const support = neighbors(arm[0]).filter((s) => trunk.includes(s));
    if (
      support.length !== 1 ||
      !neighbors(support[0]).includes(core) ||
      anchors.some((s) => !neighbors(s).includes(support[0])) ||
      !arm.every((s) => neighbors(joint).includes(s)) ||
      !neighbors(arm[0]).includes(arm[1])
    )
      return;
    const forearm = [...proximal].filter((s) => !anchors.includes(s));
    if (
      forearm.length !== 3 ||
      !forearm.some((s) => neighbors(palm).includes(s)) ||
      forearm.some((s) => neighbors(s).includes(joint))
    )
      return;
    return { hand, palm, forearm, arm, shoulder: [joint], core, braced: true };
  }
  const shoulderParts = neighbors(joint).filter((s) => s !== core);
  const elbows = shoulderParts.filter(
    (part) => !reach(palm, [part]).has(joint),
  );
  if (elbows.length !== 1) return;
  const shoulder = [joint, ...shoulderParts.filter((s) => s !== elbows[0])];
  const distal = reach(palm, elbows);
  const forearm = [...proximal].filter((s) => distal.has(s));
  const arm = [...proximal].filter(
    (s) => !distal.has(s) && !shoulder.includes(s),
  );
  if (!forearm.length || !arm.includes(elbows[0]) || shoulder.length < 2)
    return;
  return { hand, palm, forearm, arm, shoulder, core };
}

export function heldToolPlan(
  held: IHeldTool,
  strip: IStripResult,
  geometry: IGalleryGeometry,
  existing?: ReturnType<typeof galleryCutPlan>,
): ReturnType<typeof galleryCutPlan> | undefined {
  if (held.equipmentId === 'mediumvibroblade')
    return existing && wristBladePlan(held, strip, geometry, existing);
  if (held.equipmentId === 'retractable-blade')
    return retractableBladePlan(held, strip, geometry, existing);
  // An independent hand plan cannot replace an existing torso plan.
  if (
    existing ||
    held.owner === S.LEFT_FOREARM ||
    held.owner === S.RIGHT_FOREARM
  )
    return;
  if (held.equipmentId === 'sword') return swordGripPlan(held, strip, geometry);
  if (held.owner === S.LEFT_HAND) return leftHatchetPlan(held, strip, geometry);
  if (held.equipmentId === 'mace') return heldMacePlan(held, strip, geometry);
  const { surfaces } = strip;
  const mesh = stripMesh(surfaces, G.Upper);
  // The original contact graph defines the fingers even when a fitted
  // tool shifts to a different side of the closed hand.
  const parts = heldArm(mesh, held.originalTool ?? held.tool);
  if (!parts || !inToolHand(mesh, parts, held.tool, held.grip)) return;
  const removed = heldArmCuts(surfaces, mesh, parts);
  if (!removed) return;
  const { core } = parts,
    side = removed[0].plane.point[0];
  const { lo, hi } = groupBounds(surfaces, G.Upper);
  const plan = galleryCutPlan(surfaces, geometry);
  if (parts.braced) return heldArmPlan(surfaces, geometry, removed, plan);
  const replaced = new Set([...removed.map((c) => c.section), S.RIGHT_TORSO]);
  const fist = underFistCuts(mesh, strip);
  const left =
    fist && heldArmPlan(surfaces, geometry, fist, plan, S.LEFT_TORSO);
  const other = (left ?? plan).refined.filter((c) => !replaced.has(c.section));
  const check = createSectionGeometryCheck(surfaces);

  // Clear separate fittings first. If halfway across the casting
  // intersects a bank of recesses, try the inner quarter of that span.
  // Both the standalone plane and the complete cascade must seal.
  for (const wall of [core.hi[0] / 2, (core.hi[0] * 3) / 8]) {
    const fixtures: ISectionCut = {
      section: S.RIGHT_TORSO,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      plane: { point: [wall, 0, 0], normal: [1, 0, 0] },
      bounds: { lo: [wall, lo[1], lo[2]], hi: [side, hi[1], hi[2]] },
    };
    const clip: ISectionCut = {
      section: S.RIGHT_TORSO,
      group: G.Upper,
      mode: Mode.CLIP_AND_CAP,
      plane: { point: [wall, 0, 0], normal: [1, 0, 0] },
      bounds: { lo, hi },
      clipBounds: true,
    };
    const refined = [...other, ...removed, fixtures, clip];
    if (
      !check(fixtures).length &&
      !check(clip).length &&
      closedCascade(surfaces, refined, clip, geometry.configuration)
    )
      return { seed: plan.seed, refined };
  }
}
