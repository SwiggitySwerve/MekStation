/**
 * The WHM-6R print has one wide belt above a pair of narrow thigh collars.
 * Keep the two round fittings on the front of the pelvis when a leg goes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { legChainsForConfiguration } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { nestedLeg } from './cutsLegSeams';
import { jumpContours } from './jumpCuts';
import { stripMesh } from './stripMesh';
import { shellWitness, witnessedShell } from './stripShellGeometry';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

export function warhammerLegCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'warhammer-primitive') return cuts;
  const lower = groupBounds(surfaces, G.Lower);
  const lanes = cuts.filter((c) => c.group === G.Lower);
  if (
    !lower.has ||
    lanes.length !== 6 ||
    lanes.some(
      (c) =>
        c.mode !== Mode.CLIP_AND_CAP ||
        !c.bounds ||
        !c.clipBounds ||
        c.plane.normal[2] !== -1,
    )
  )
    return cuts;

  const legs = legChainsForConfiguration(C.BIPED);
  const center = lanes.find((c) => c.section === legs[0].thigh)?.bounds?.hi[0];
  if (center === undefined) return cuts;
  const mesh = stripMesh(surfaces, G.Lower);
  // At nine tenths of the height the two collars have separated from the
  // plate. Ignore any smaller contour inside that plate on the studio mesh.
  const top = lower.hi[2],
    slice = top - (top - lower.lo[2]) / 10;
  const profiles = jumpContours(mesh, slice);
  const plate = profiles.find((b) => b.min.x < center && b.max.x > center);
  if (!plate) return cuts;
  const left = profiles.filter((b) => b.max.x < plate.min.x),
    right = profiles.filter((b) => b.min.x > plate.max.x);
  if (left.length !== 1 || right.length !== 1) return cuts;
  const inner = Math.min(center - left[0].max.x, right[0].min.x - center);
  const outer = Math.max(center - plate.min.x, plate.max.x - center);
  if (inner <= outer) return cuts;

  // Stay one quarter of the gap inside the collars. The box reaches
  // above their tips. Opening toward the front clears the round fittings,
  // and tapering toward the floor takes the inboard edge of the boots.
  const width = inner - (inner - outer) / 4,
    ceiling = slice + (top - slice) / 4;
  const forward = 1 / 10,
    rise = 1 / 12,
    length = Math.hypot(1, forward, rise);
  const check = createSectionGeometryCheck(surfaces);
  const changes = new Map<ISectionCut, ISectionCut>();
  for (const [i, { thigh, shin, foot }] of legs.entries()) {
    const [root, knee, ankle] = [thigh, shin, foot].map((id) =>
      lanes.find((c) => c.section === id),
    );
    if (
      !root?.bounds ||
      !knee ||
      !ankle ||
      (i ? root.bounds.lo[0] : root.bounds.hi[0]) !== center ||
      root.bounds.hi[2] !== top ||
      root.plane.point[2] >= slice ||
      root.plane.point[2] <= knee.plane.point[2] ||
      knee.plane.point[2] <= ankle.plane.point[2]
    )
      return cuts;
    const sign = i ? 1 : -1;
    const { lo, hi } = root.bounds;
    const next: ISectionCut = {
      ...root,
      bounds: { lo, hi: [hi[0], hi[1], ceiling] },
      plane: {
        point: [center + sign * width, 0, ceiling],
        normal: [sign / length, -forward / length, -rise / length],
      },
    };
    if (check(next).length || !nestedLeg(surfaces, next, [knee, ankle]))
      return cuts;
    changes.set(root, next);
  }

  // Inspect both losses together. A shallower cut can leave the two
  // closed collar tips floating. Preserve the original separate details.
  const selected = [...changes.values()];
  const result = segmentBodySurfaces(
    surfaces,
    selected.map((c) => c.section),
    selected,
  );
  const bridge = stripMesh(result.surfaces, G.Lower);
  if (
    bridge.shells.length !== mesh.shells.length ||
    mesh.shells.some(
      (s) =>
        (s.hi[0] < center || s.lo[0] > center) &&
        !witnessedShell(bridge, shellWitness(s)),
    ) ||
    countOpenSeams(surfaces, result.surfaces, selected)
  )
    return cuts;
  return cuts.map((c) => changes.get(c) ?? c);
}
