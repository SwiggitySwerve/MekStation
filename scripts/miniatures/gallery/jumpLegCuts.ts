/**
 * Follow the sides of the jumping OTT-7J's two splayed feet where they
 * meet the smoke. The plume stays with the plinth when a leg is lost.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { jumpContours } from './jumpCuts';
import { stripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

export function jumpLegCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'ostscout-mid-jump') return cuts;
  const legs = [S.LEFT_SHIN, S.LEFT_FOOT, S.RIGHT_SHIN, S.RIGHT_FOOT];
  const originals = cuts.filter((c) => legs.includes(c.section));
  if (
    originals.length !== legs.length ||
    new Set(originals.map((c) => c.section)).size !== legs.length ||
    originals.some(
      (c) =>
        c.group !== G.Lower ||
        c.mode !== SectionCutMode.CLIP_AND_CAP ||
        !c.clipBounds ||
        !c.bounds ||
        c.plane.normal[1] <= 0,
    )
  )
    return cuts;
  const mesh = stripMesh(surfaces, G.Lower);
  if (mesh.shells.length !== 1) return cuts;
  const unit = mesh.shells[0].hi[2] / 100;
  const check = createSectionGeometryCheck(surfaces);

  // In the sloping plane's coordinates the gap runs along y. At a weld
  // the contours overlap in projection, so follow the boot's back edge
  // with only the clearance required by its protruding tread.
  function band(
    cut: ISectionCut,
    [bottom, top]: [number, number],
    [sample, yaw, rise]: [number, number, number],
    tread?: number,
  ): ISectionCut | undefined {
    const left = cut.section === S.LEFT_FOOT || cut.section === S.LEFT_SHIN;
    const z = sample * unit;
    const positions = mesh.positions.map((v, i, p) =>
      i % 3 === 1 ? v - yaw * p[i - 1] : v,
    );
    const profiles = jumpContours({ ...mesh, positions }, z);
    const plume = profiles.filter(
      (b) => b.min.x < -3 * unit && b.max.x > 5 * unit,
    );
    const rear = Math.min(
      ...profiles
        .filter((b) => (left ? b.max.x < 3 * unit : b.min.x > 5 * unit))
        .map((b) => b.min.y),
    );
    if (
      plume.length !== 1 ||
      !Number.isFinite(rear) ||
      (tread === undefined && rear <= plume[0].max.y)
    )
      return;
    const y =
      tread === undefined ? (rear + plume[0].max.y) / 2 : rear - tread * unit;
    const { lo, hi } = cut.bounds!;
    const length = Math.hypot(yaw, rise, 1);
    return {
      ...cut,
      bounds: {
        lo: [lo[0], lo[1], bottom * unit],
        hi: [hi[0], hi[1], top * unit],
      },
      plane: {
        point: [0, y, z],
        normal: [-yaw / length, 1 / length, -rise / length],
      },
    };
  }

  // Heights are percentages of this sculpt. Each plane's slopes follow
  // its local tread, heel or calf. Overlap adjacent bands to prevent a
  // sliver surviving the cut. The low right toe grazes a separate puff.
  const replacements = new Map<ISectionCut, ISectionCut[]>();
  for (const cut of originals) {
    const parts = (() => {
      switch (cut.section) {
        case S.LEFT_SHIN:
          return [band(cut, [23.4, 38], [24, 0.39, 0.49])];
        case S.RIGHT_SHIN:
          return [band(cut, [22.5, 38], [24, -0.7, 0.35])];
        case S.LEFT_FOOT:
          return [
            band(cut, [8.875, 20.32], [14, 0.716, -1.28], 1.4),
            band(cut, [20.25, 24], [19.5, 0.28, 0.03], 1.72),
          ];
        case S.RIGHT_FOOT:
          return [
            band(cut, [7.65, 8.75], [8.5, 1.5, -1.3], 0.35),
            // Follow the sole over the round puff before turning inward
            // at the heel. An early turn slices the dome off the smoke.
            band(cut, [8.625, 16.4], [11, 0.27, -1.34], 0.4),
            band(cut, [16.33, 24], [22.5, -0.91, 0.25]),
          ];
        default:
          return [];
      }
    })();
    if (
      !parts.every((c) => c !== undefined) ||
      parts.some((c) => check(c).length)
    )
      return cuts;
    replacements.set(cut, parts);
  }
  const plan = cuts.flatMap((c) => replacements.get(c) ?? c);
  for (const root of [...legs, S.LEFT_THIGH, S.RIGHT_THIGH]) {
    const gone = sectionSubtree(root, C.BIPED);
    const selected = plan.filter((c) => gone.includes(c.section));
    const after = segmentBodySurfaces(surfaces, gone, selected).surfaces;
    if (
      countOpenSeams(surfaces, after, selected) ||
      stripMesh(after, G.Lower).shells.length !== 1
    )
      return cuts;
  }
  return plan;
}
