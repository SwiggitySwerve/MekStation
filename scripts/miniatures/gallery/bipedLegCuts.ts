/**
 * Shared preconditions for replacing both root cuts of a biped print, the
 * hinged plane and hip crowns those cuts are fitted to, and the check that
 * both losses together still leave one closed pelvis.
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

import type { IStripMesh } from './stripMesh';

import { soleLowerShell } from './soleShell';

interface ILegChain {
  readonly root: ISectionCut;
  /** The root cut's own box, reaching the waist. */
  readonly bounds: ISectionCutBounds;
  readonly knee: ISectionCut;
  readonly ankle: ISectionCut;
}

export interface IBipedLegs {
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

/** A 45 degree plane hinged on the top edge of a hip wall. The whole box
 * outside the wall lies below it, including faces level with the waist. */
export function hingedThighPlane(
  right: boolean,
  wall: number,
  waist: number,
): ISectionCut['plane'] {
  return {
    point: [wall, 0, waist],
    normal: [(right ? 1 : -1) * Math.SQRT1_2, 0, -Math.SQRT1_2],
  };
}

/** Upper shells that stand on the waist wholly outside one hip wall. */
export function hipCrowns(
  upper: IStripMesh,
  right: boolean,
  wall: number,
  waist: number,
): IStripMesh['shells'] {
  return upper.shells.filter(
    (s) => s.lo[2] === waist && (right ? s.lo[0] > wall : s.hi[0] < wall),
  );
}

/** The pelvis left when both legs go, if it is one closed shell. */
export function solePelvis(
  surfaces: readonly IMiniatureSurface[],
  selected: readonly ISectionCut[],
): IStripMesh | undefined {
  const result = segmentBodySurfaces(
    surfaces,
    selected.map((c) => c.section),
    selected,
  );
  return soleLowerShell(surfaces, result.surfaces, selected);
}
