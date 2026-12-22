/**
 * A conversion can leave the tips of the thighs above the waist split,
 * or a closed knee insert inside the lower mesh but in the upper group.
 * Determine ownership from the original triangles, never screen position.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { crosses } from '../mounts/checks';
import { CLINT_CHASSIS, clintHipCrown } from './clintHipCrown';
import { selectedShells, selectsExactly } from './cutsShell';
import { moveShells } from './moveShells';
import { orionHipBlocks } from './orionHipBlocks';
import { envelope } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import {
  fragmentTree,
  shellWitness,
  witnessedShell,
} from './stripShellGeometry';
import { ShellContacts, StripSupports } from './stripSupports';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

/** Match the open waist boundary of a single lower thigh. A cap also
 * attached to the torso, pelvis or opposite thigh must stay on the body. */
function waistCaps(
  body: Body,
  upper: IStripMesh,
  parts: readonly Shell[],
  thigh: ISectionCut,
) {
  const lower = stripMesh(body, G.Lower);
  const removed = selectedShells(body, lower, thigh);
  const waist = Math.max(...lower.shells.map((s) => s.hi[2]));
  const rise = waist - thigh.plane.point[2];
  return parts.filter((s) => {
    // Decimation can lift one corner of the opposite hip beyond the seam.
    if (rise <= 0 || s.lo[2] < waist - rise / 100 || s.hi[2] > waist + rise / 3)
      return false;
    const tree = fragmentTree(upper, [s]);
    const mating = lower.shells.filter(
      (t) => t.hi[2] >= s.lo[2] && crosses(tree, fragmentTree(lower, [t])),
    );
    return (
      mating.length === 1 &&
      removed.includes(mating[0]) &&
      mating[0].hi[2] === s.lo[2] &&
      mating[0].lo[2] < thigh.plane.point[2]
    );
  });
}

/** The insert is not surface-connected. In a temporary mesh only, test
 * all original shells for solid containment using the strip verifier's
 * multi-direction ray casts. An air gap in the knee is not a housing. */
function kneeInserts(
  body: Body,
  parts: readonly Shell[],
  thigh: ISectionCut,
  shin: ISectionCut,
) {
  const bounds = thigh.bounds;
  if (!thigh.clipBounds || !bounds || thigh.plane.normal[2] !== -1) return [];
  const knee = shin.plane.point[2];
  const span = (thigh.plane.point[2] - knee) / 3;
  const inserts = parts.filter(
    (s) =>
      s.lo[2] > knee - span &&
      s.hi[2] < knee + span &&
      inBounds(...s.lo, bounds) &&
      inBounds(...s.hi, bounds),
  );
  if (!inserts.length) return [];
  const probe = moveShells(
    body,
    G.Upper,
    inserts.map((s) => s.id),
  );
  if (!probe) return [];
  const combined = stripMesh(probe.surfaces, G.Lower);
  const supports = new StripSupports(combined);
  const housing = combined.shells.filter(
    (s) => s.lo[2] < knee - span && s.hi[2] > knee + span,
  );
  return inserts.filter((s) => {
    const part = witnessedShell(combined, shellWitness(s));
    return (
      part &&
      !supports.neighbors(part.id).length &&
      housing.filter((h) => supports.embedded(part.id, h.id)).length === 1
    );
  });
}

export function legDetail(
  body: Body,
  cuts: readonly ISectionCut[],
  section: S,
  modelId?: string,
): ISectionCut | undefined {
  const left = section === S.LEFT_THIGH;
  if (!left && section !== S.RIGHT_THIGH) return;
  const parents = cuts.filter(
    (c) => c.section === section && c.group === G.Lower,
  );
  const [thigh] = parents;
  if (parents.length !== 1 || !thigh.bounds || thigh.plane.normal[2] !== -1)
    return;
  const upper = stripMesh(body, G.Upper);
  const contacts = new ShellContacts(upper);
  const parts = upper.shells.filter(
    (s) =>
      (left ? s.hi[0] < 0 : s.lo[0] > 0) &&
      !s.triangles.some((t) => upper.protectedFaces.has(t)) &&
      !contacts.neighbors(s.id).length,
  );
  const shin = cuts.find(
    (c) =>
      c.group === G.Lower && c.section === (left ? S.LEFT_SHIN : S.RIGHT_SHIN),
  );
  const selected =
    thigh.mode === Mode.REMOVE_SHELLS
      ? (orionHipBlocks(modelId, body, upper, parts, thigh) ??
        waistCaps(body, upper, parts, thigh))
      : shin && kneeInserts(body, parts, thigh, shin);
  if (!selected?.length) return;
  const bounds = envelope(selected);
  const extra: ISectionCut = {
    section,
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    bounds,
    plane: { point: [0, 0, bounds.hi[2]], normal: [0, 0, -1] },
  };
  if (selectsExactly(body, upper, extra, selected)) return extra;
}

/** Derive the complete expected selector again on the final bare body.
 * Reject a larger box, even if today's mesh has no other details in it. */
export function verifiedLegDetail(
  body: Body,
  cuts: readonly ISectionCut[],
  extra: ISectionCut,
  modelId?: string,
): boolean {
  const { bounds, plane, section } = extra;
  if (
    !bounds ||
    extra.group !== G.Upper ||
    extra.mode !== Mode.REMOVE_SHELLS ||
    cuts.filter((c) => c.section === section && c.group === G.Upper).length !==
      1
  )
    return false;
  const expected =
    modelId === CLINT_CHASSIS
      ? clintHipCrown(body, cuts, section)
      : legDetail(body, cuts, section, modelId);
  return (
    !!expected?.bounds &&
    bounds.lo.every(
      (v, i) =>
        v === expected.bounds!.lo[i] &&
        bounds.hi[i] === expected.bounds!.hi[i] &&
        plane.normal[i] === expected.plane.normal[i] &&
        plane.point[i] === expected.plane.point[i],
    )
  );
}
