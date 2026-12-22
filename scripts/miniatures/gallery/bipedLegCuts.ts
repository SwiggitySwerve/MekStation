/**
 * Shared preconditions for replacing both root cuts of a biped print, and
 * the check that both losses together still leave one closed pelvis.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  type ISectionCut,
  type ISectionCutBounds,
  SectionCutMode as Mode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { legChainsForConfiguration } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { stripMesh, type IStripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';

interface ILegChain {
  readonly root: ISectionCut;
  /** The root cut's own box, reaching the waist. */
  readonly bounds: ISectionCutBounds;
  readonly knee: ISectionCut;
  readonly ankle: ISectionCut;
}

interface IBipedLegs {
  /** Lowest point of the lower group. */
  readonly floor: number;
  readonly waist: number;
  /** The plane where the two root boxes meet. */
  readonly center: number;
  readonly legs: readonly ILegChain[];
}

/** Both legs, left first, when each has one capped, bounded, downward cut
 * per joint in descending order and the two root boxes meet at one plane
 * below an upper group. */
export function bipedLegs(
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): IBipedLegs | undefined {
  const lower = groupBounds(surfaces, G.Lower);
  if (!lower.has || !surfaces.some((s) => s.group === G.Upper)) return;
  const waist = lower.hi[2];
  const legs: ILegChain[] = [];
  for (const { thigh, shin, foot } of legChainsForConfiguration(C.BIPED)) {
    const chain = [thigh, shin, foot].map((id) =>
      cuts.filter((c) => c.section === id),
    );
    if (chain.some((row) => row.length !== 1)) return;
    const [root, knee, ankle] = chain.map((row) => row[0]);
    if (
      [root, knee, ankle].some(
        (c) =>
          c.group !== G.Lower ||
          c.mode !== Mode.CLIP_AND_CAP ||
          !c.clipBounds ||
          !c.bounds ||
          c.plane.normal[2] !== -1,
      ) ||
      !root.bounds ||
      root.bounds.hi[2] !== waist ||
      ankle.plane.point[2] >= knee.plane.point[2] ||
      knee.plane.point[2] >= root.plane.point[2]
    )
      return;
    legs.push({ root, bounds: root.bounds, knee, ankle });
  }
  const center = legs[0].bounds.hi[0];
  if (center !== legs[1].bounds.lo[0]) return;
  return { floor: lower.lo[2], waist, center, legs };
}

/** The pelvis left when both legs go. It must be a single shell with every
 * seam closed. A closed seam alone can hide a loose fragment beside it. */
export function solePelvis(
  surfaces: readonly IMiniatureSurface[],
  selected: readonly ISectionCut[],
): IStripMesh | undefined {
  const result = segmentBodySurfaces(
    surfaces,
    selected.map((c) => c.section),
    selected,
  );
  const bridge = stripMesh(result.surfaces, G.Lower);
  if (
    bridge.shells.length === 1 &&
    !countOpenSeams(surfaces, result.surfaces, selected)
  )
    return bridge;
}
