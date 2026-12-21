/**
 * A capped remnant can survive at the corner of the shoulder and the nose
 * or waist. Follow the detached piece without cutting the neighboring leg.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from './types';

import { finishRecessedFlanks } from './collarBounds';
import { retryArmAssembly } from './cutsArmAssembly';
import { beltArmCuts } from './cutsBeltArms';
import { retryCrossedArm } from './cutsCrossedArm';
import { followGunArm } from './cutsGunArm';
import { inwardFist } from './cutsInwardFist';
import { maskedRackCuts } from './cutsMaskedRack';
import { pitchedArmCuts } from './cutsPitchedSleeve';
import { jointRackCuts } from './cutsTripodRacks';
import { weldedReach } from './cutsWeldedReach';
import { ostscoutCuts } from './ostscoutCuts';
import { touches } from './repairFragments';
import { stripMesh, type IStripMesh } from './stripMesh';
import { shellTree } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { attached } from './verifyFragments';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];
type Shell = IStripMesh['shells'][number];

function damage(body: Body, cuts: Cuts, root: ISectionCut) {
  const omitted = sectionSubtree(root.section, C.BIPED);
  const selected = cuts.filter((c) => omitted.includes(c.section));
  const { surfaces } = segmentBodySurfaces(body, omitted, selected);
  if (countOpenSeams(body, surfaces, selected)) return;
  return stripMesh(surfaces, root.group);
}

function vertex(mesh: IStripMesh, index: number) {
  const k = 3 * mesh.indices[index];
  return pointKey(
    mesh.positions[k],
    mesh.positions[k + 1],
    mesh.positions[k + 2],
  );
}

/** A capped ornament that was already floating on the artist print is
 * not evidence for moving the shoulder. Require an intact path to the
 * glass and an actual source vertex in every newly isolated piece. Use
 * the complete source sleeve so an arm-only cut leaves no second lip
 * behind the torso's front wall. */
function sleeves(
  source: IStripMesh,
  after: IStripMesh,
  pieces: readonly Shell[],
) {
  const reached = new Set(
    source.shells
      .filter((s) =>
        s.triangles.some((t) => source.materialByTriangle[t] === M.Eye),
      )
      .map((s) => s.id),
  );
  const contacts = new ShellContacts(source);
  for (const id of reached)
    for (const next of contacts.neighbors(id)) reached.add(next);
  const original = new Map<string, Shell>();
  for (const id of reached)
    for (const t of source.shells[id].triangles)
      for (let j = 0; j < 3; j++)
        original.set(vertex(source, 3 * t + j), source.shells[id]);
  const owners = new Set<Shell>();
  for (const s of pieces) {
    let owner: Shell | undefined;
    for (const t of s.triangles)
      for (let j = 0; j < 3; j++) {
        const part = original.get(vertex(after, 3 * t + j));
        if (!part) continue;
        if (owner && owner !== part) return;
        owner = part;
      }
    if (!owner || owner.triangles.some((t) => source.protectedFaces.has(t)))
      return;
    owners.add(owner);
  }
  return [...owners];
}

/** In a single welded pose a second small cap can lie just inside the
 * torso or wrist plane. Keep the entire shift under one percent of the
 * print height and require a single connected survivor. */
function resliceLip(
  body: Body,
  cuts: Cuts,
  root: ISectionCut,
  mesh: IStripMesh,
  pad: number,
): ISectionCut | undefined {
  const { normal, point } = root.plane;
  const axis = normal.findIndex((n) => Math.abs(n) === 1);
  if (axis < 0 || mesh.shells.length !== 2) return;
  const sign = normal[axis];
  const lip = mesh.shells.find(
    (s) => !s.triangles.some((t) => mesh.protectedFaces.has(t)),
  );
  if (!lip || new ShellContacts(mesh).neighbors(lip.id).length) return;
  const edge = sign < 0 ? lip.lo : lip.hi;
  const inside = sign < 0 ? lip.hi : lip.lo;
  const next = inside[axis] - sign * pad;
  if (
    Math.abs(edge[axis] - point[axis]) > pad ||
    Math.abs(next - point[axis]) > 50 * pad
  )
    return;
  const pivot: [number, number, number] = [...point];
  pivot[axis] = next;
  const adjusted = { ...root, plane: { normal, point: pivot } };
  if (createSectionGeometryCheck(body)(adjusted).length) return;
  const changed = cuts.map((c) => (c === root ? adjusted : c));
  if (damage(body, changed, adjusted)?.shells.length === 1) return adjusted;
}

function followArm(
  body: Body,
  cuts: Cuts,
  torso: ISectionCut,
  arm: ISectionCut,
  distal: Cuts,
): Cuts {
  const sign = arm.plane.normal[0];
  const { group } = arm;
  const rigid = group === G.Lower;
  const head = cuts.find((c) => c.section === S.HEAD);
  const bounds = torso.bounds;
  if (
    !torso.clipBounds ||
    !bounds ||
    Math.abs(sign) !== 1 ||
    torso.plane.normal[0] !== sign ||
    [torso, arm, ...distal].some(
      (c) => c.group !== group || c.mode !== Mode.CLIP_AND_CAP,
    ) ||
    distal.some((c) => !c.clipBounds || !c.bounds) ||
    (rigid
      ? !arm.clipBounds || arm.bounds?.lo[2] !== bounds.lo[2]
      : arm.bounds ||
        head?.plane.normal[1] !== 1 ||
        bounds.hi[1] !== head.plane.point[1])
  )
    return cuts;
  const wall = sign * torso.plane.point[0];
  const shoulder = sign * arm.plane.point[0];
  const gap = shoulder - wall;
  if (wall <= 0 || gap <= 0) return cuts;
  const top = groupBounds(body, group);
  const pad = (top.hi[2] - top.lo[2]) * 0.0002;
  const after = damage(body, cuts, torso);
  if (!after) return cuts;
  const near = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const parts = after.shells.filter((s) => {
    if (near(s) <= wall || s.triangles.some((t) => after.protectedFaces.has(t)))
      return false;
    const far = sign < 0 ? -s.lo[0] : s.hi[0];
    return rigid
      ? Math.abs(s.hi[2] - bounds.lo[2]) < pad &&
          far > shoulder &&
          s.lo[2] > top.lo[2]
      : s.lo[1] >= bounds.hi[1] - pad && Math.abs(far - shoulder) < pad;
  });
  if (!parts.length) return cuts;
  const source = stripMesh(body, group);
  if (rigid && source.shells.length !== 1) return cuts;
  const limits = rigid ? parts : sleeves(source, after, parts);
  if (!limits) return cuts;
  const edge = Math.min(shoulder, ...limits.map((s) => near(s) - pad));
  const floor = rigid
    ? Math.min(...parts.map((s) => s.lo[2] - pad))
    : top.lo[2];
  // Keep four fifths of the shoulder gap. A leg descending from the
  // waist is not a wrist, even on a pose with no separate hip mesh.
  if (
    shoulder - edge > gap / 5 ||
    (rigid && bounds.lo[2] - floor > (top.hi[2] - bounds.lo[2]) / 5)
  )
    return cuts;
  const contacts = new ShellContacts(after);
  if (
    parts.some(
      (s) =>
        contacts.neighbors(s.id).length ||
        (!rigid && attached(shellTree(after, s.id), G.Lower, body)),
    )
  )
    return cuts;

  // Include only the detached pieces. Even one other surviving triangle
  // inside the new arm volume could belong to a thigh or the cockpit.
  const box = new Box3(new Vector3(...top.lo), new Vector3(...top.hi));
  box.min.z = floor;
  if (sign < 0) box.max.x = -edge;
  else box.min.x = edge;
  if (
    after.shells.some(
      (s) => !parts.includes(s) && touches(box, after, s.triangles),
    )
  )
    return cuts;

  const changes = new Map<ISectionCut, ISectionCut>();
  const check = createSectionGeometryCheck(body);
  for (const c of [arm, ...distal]) {
    const plane =
      c === arm
        ? { normal: arm.plane.normal, point: [sign * edge, 0, 0] as const }
        : c.plane;
    const b = c.bounds;
    if (!b) {
      changes.set(c, { ...c, plane });
      continue;
    }
    const lo: [number, number, number] = [...b.lo];
    const hi: [number, number, number] = [...b.hi];
    if (rigid) lo[2] = Math.min(lo[2], floor);
    if (c !== arm) {
      const inner = sign < 0 ? hi : lo;
      // Seam refinement can put the forearm just outside the new shoulder.
      // Never shrink an existing hand cut or relocate an unrelated wrist.
      if (
        sign * inner[0] < edge ||
        Math.abs(sign * inner[0] - shoulder) > gap / 10
      )
        return cuts;
      inner[0] = sign * edge;
    }
    changes.set(c, { ...c, plane, bounds: { lo, hi } });
  }
  if ([...changes.values()].some((c) => check(c).length)) return cuts;
  let updated = cuts.map((c) => changes.get(c) ?? c);
  for (const c of [...changes.values()].reverse().concat(torso)) {
    const remaining = damage(body, updated, c);
    if (!remaining) return cuts;
    if (rigid && remaining.shells.length !== 1) {
      if (
        c !== torso &&
        c.section !== S.LEFT_HAND &&
        c.section !== S.RIGHT_HAND
      )
        return cuts;
      const next = resliceLip(body, updated, c, remaining, pad);
      if (!next) return cuts;
      updated = updated.map((k) => (k === c ? next : k));
    }
  }
  return updated;
}

export function clearArmShards(
  body: Body,
  cuts: Cuts,
  configuration: C,
  paired: readonly IRemoval[] = [],
): Cuts {
  if (configuration !== C.BIPED && configuration !== C.TRIPOD) return cuts;
  if (configuration === C.TRIPOD) {
    const joint = jointRackCuts(body, cuts, paired);
    if (joint) return joint;
  } else {
    const joint =
      maskedRackCuts(body, cuts, paired) ?? beltArmCuts(body, cuts, paired);
    if (joint) return joint;
  }
  let result = cuts;
  for (const [side, upper, forearm, hand] of [
    [S.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_HAND],
    [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, S.RIGHT_HAND],
  ] as const) {
    const torso = result.find((c) => c.section === side);
    const arm = result.find((c) => c.section === upper);
    const distal = result.filter(
      (c) => c.section === forearm || c.section === hand,
    );
    if (!torso || !arm) continue;
    const assembly = retryArmAssembly(
      body,
      result,
      configuration,
      torso,
      arm,
      distal,
    );
    if (assembly) {
      result = assembly;
      continue;
    }
    if (configuration !== C.BIPED) continue;
    result = followArm(body, result, torso, arm, distal);
    const elbow = distal.find((c) => c.section === forearm);
    const wrist = distal.find((c) => c.section === hand);
    if (!elbow || !result.includes(arm)) continue;
    if (
      !wrist &&
      distal.length === 1 &&
      result.filter((c) => c.section === upper).length === 1
    ) {
      result = followGunArm(body, result, torso, arm, elbow);
      continue;
    }
    // Keep any extra cut previously registered for a separate attachment.
    if (
      !wrist ||
      distal.length !== 2 ||
      result.filter((c) => c.section === side || c.section === upper).length !==
        2
    )
      continue;
    const crossed =
      retryCrossedArm(body, torso, arm, elbow, wrist) ??
      inwardFist(body, torso, arm, elbow, wrist) ??
      (!paired.length
        ? weldedReach(body, torso, arm, elbow, wrist, damage)
        : undefined);
    if (crossed)
      result = result.map(
        (c) => crossed.find((k) => k.section === c.section) ?? c,
      );
  }
  if (configuration !== C.BIPED) return result;
  const flanks = finishRecessedFlanks(body, result, paired);
  return pitchedArmCuts(body, flanks, paired) ?? ostscoutCuts(body, flanks);
}
