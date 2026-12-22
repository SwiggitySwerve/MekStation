/**
 * Apply each proposed cut to the artist surfaces. Check the new seam, not
 * the cleanliness of the entire, already simplified gallery mesh.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  GalleryCutRole,
  galleryCutRole,
  SectionCutMode,
  type IChassisHardpointTable,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  effectiveSection,
  legChainsForConfiguration,
  sectionSubtree,
  sectionTreeForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';

import type { IClearanceCheck } from './verifyClearance';

import { verifiedLegDetail } from './lightLegDetail';
import { createDamageCheck } from './verifyDamage';
import { countOpenSeams } from './verifySeams';

function sameVisor(
  before: readonly IMiniatureSurface[],
  after: readonly IMiniatureSurface[],
) {
  const eyes = (mesh: readonly IMiniatureSurface[]) =>
    mesh.filter((s) => s.material === M.Eye);
  const a = eyes(before),
    b = eyes(after);
  return (
    a.length === b.length &&
    a.every((s, i) => {
      const t = b[i];
      return (
        s === t ||
        (s.group === t.group &&
          s.indices.length === t.indices.length &&
          s.indices.every((v, j) => {
            const u = t.indices[j];
            return (
              s.positions[v * 3] === t.positions[u * 3] &&
              s.positions[v * 3 + 1] === t.positions[u * 3 + 1] &&
              s.positions[v * 3 + 2] === t.positions[u * 3 + 2]
            );
          }))
      );
    })
  );
}

interface ICutReview {
  readonly issues: readonly string[];
  readonly surfaces: readonly IMiniatureSurface[];
}

type Review = (cut: ISectionCut) => ICutReview;

// A fitting retry creates a new immutable cut. Reuse the exact final
// geometry for the same body and cut, never the section name alone.
const reviews = new WeakMap<readonly IMiniatureSurface[], Review>();

function reviewFor(body: readonly IMiniatureSurface[]): Review {
  const previous = reviews.get(body);
  if (previous) return previous;
  const cache = new WeakMap<ISectionCut, ICutReview>();
  const review = (cut: ISectionCut) => {
    const cached = cache.get(cut);
    if (cached) return cached;
    const id = cut.section;
    const issues = new Set<string>();
    const result = segmentBodySurfaces(body, [id], [cut]);
    const after = result.surfaces;
    if (!result.removedTriangles) issues.add('cut-empty:' + id);
    if (!after.some((s) => s.group === cut.group && s.indices.length > 0))
      issues.add('cut-erased:' + id);
    if (body.some((s) => s.group !== cut.group && !after.includes(s)))
      issues.add('cut-group:' + id);
    if (
      id === S.HEAD
        ? after.some((s) => s.material === M.Eye && s.indices.length)
        : !sameVisor(body, after)
    )
      issues.add('cut-visor:' + id);
    if (cut.mode === SectionCutMode.CLIP_AND_CAP) {
      const open = countOpenSeams(body, after, [cut]);
      if (open) issues.add('cut-open:' + id + '@' + open);
    }
    const checked = { issues: [...issues], surfaces: after };
    cache.set(cut, checked);
    return checked;
  };
  reviews.set(body, review);
  return review;
}

/** The fitter may evaluate these geometry rules before any seat exists. */
export function createSectionGeometryCheck(body: readonly IMiniatureSurface[]) {
  const review = reviewFor(body);
  return (cut: ISectionCut): readonly string[] => review(cut).issues;
}

/** A torso plane can close alone and still open when the arm leaves.
 * Evaluate the same combined omission used for the damaged preview. */
export function closedCascade(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  root: ISectionCut,
  configuration?: IChassisHardpointTable['configuration'],
): boolean {
  const omitted = sectionSubtree(root.section, configuration);
  const selection = cuts.filter((c) => omitted.includes(c.section));
  if (selection.length < 2) return true;
  const after = segmentBodySurfaces(body, omitted, selection);
  return !countOpenSeams(body, after.surfaces, selection);
}

export function verifySections(
  body: readonly IMiniatureSurface[],
  table: IChassisHardpointTable,
  primary: readonly ISeatHardpoint[],
  level: MountLevel,
  clearance: IClearanceCheck,
): string[] {
  const cuts = table.sectionCuts ?? [];
  const issues = new Set<string>();
  if (!cuts.length) issues.add('cuts:missing');
  const nodes = sectionTreeForConfiguration(table.configuration);
  const legs = legChainsForConfiguration(table.configuration);
  const legIds = new Set(legs.flatMap((l) => [l.thigh, l.shin, l.foot]));
  for (const node of nodes) {
    // Shoulder joints leave with their side torso. Distal arm and leg
    // sections have individual cuts wherever the actuator chain exists.
    if (
      table.sections.includes(node.id) &&
      node.location !== MechLocation.CENTER_TORSO &&
      (effectiveSection(undefined, node.location) === node.id ||
        isArmLocation(node.location) ||
        legIds.has(node.id)) &&
      !cuts.some((c) => c.section === node.id)
    )
      issues.add('cut-missing:' + node.id);
  }
  const review = reviewFor(body);
  if (!cuts.length) return [...issues];
  const damage = createDamageCheck(body, table, primary, level, clearance);
  for (const cut of cuts) {
    const id = cut.section;
    const role = galleryCutRole(
      cut,
      table.configuration,
      Boolean(table.rigid),
      cuts,
    );
    if (!role) issues.add('cut-group:' + id);
    if (
      role === GalleryCutRole.LEG_DETAIL &&
      !verifiedLegDetail(body, cuts, cut, table.chassisId)
    )
      issues.add('cut-ownership:' + id);
    const checked = review(cut);
    for (const issue of checked.issues) issues.add(issue);
    for (const issue of damage(cut, checked.surfaces)) issues.add(issue);
  }
  return [...issues];
}
