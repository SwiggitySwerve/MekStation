/**
 * A rigid jump print may have a welded display base instead of two
 * independently grounded soles. Prepare a candidate only if all six
 * original leg contours are open and the whole replacement is sound.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  legChainsForConfiguration,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from './repairFragments';

import { openSeamOnly } from './cutsSeams';
import { jumpBase } from './jumpBase';
import { jumpCuts } from './jumpCuts';
import { stripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

export function repairJump(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): IFragmentRepair | undefined {
  const rows = legChainsForConfiguration(C.BIPED).map(({ thigh, shin, foot }) =>
    [thigh, shin, foot].flatMap((id) => cuts.filter((c) => c.section === id)),
  );
  const check = createSectionGeometryCheck(body);
  if (
    rows.some(
      (row) =>
        row.length !== 3 ||
        new Set(row.map((c) => c.section)).size !== 3 ||
        row.some(
          (c) =>
            c.group !== G.Lower ||
            !c.clipBounds ||
            !c.bounds ||
            c.plane.normal[2] !== -1 ||
            !openSeamOnly(c, check),
        ),
    )
  )
    return;
  const mesh = stripMesh(body, G.Lower);
  const cap = jumpBase(mesh);
  if (!cap) return;
  const { lo, hi } = groupBounds([cap], G.Lower);
  const height = mesh.shells[0].hi[2];
  if (hi[0] - lo[0] < height / 2 || hi[1] - lo[1] < height / 2) return;
  const proposed = jumpCuts(mesh, rows);
  if (!proposed) return;
  const surfaces = [...body, cap];
  const verify = createSectionGeometryCheck(surfaces);
  const plan = cuts.map((c) => proposed.get(c) ?? c);
  for (const [i, row] of rows.entries()) {
    let previous = Infinity;
    for (const old of row) {
      const cut = proposed.get(old)!;
      const { lo: a, hi: b } = cut.bounds!;
      // Preserve the entire base, rear plume and opposite leg. The
      // shallow contact patch where the heel melds into the smoke is
      // the only part of the display support inside the foot volume.
      if (
        a[1] < -0.06 * height ||
        b[2] > height / 2 ||
        (i ? a[0] < -0.05 * height : b[0] > 0.05 * height) ||
        verify(cut).length
      )
        return;
      const omitted = sectionSubtree(cut.section, C.BIPED);
      const selected = plan.filter((c) => omitted.includes(c.section));
      const result = segmentBodySurfaces(surfaces, omitted, selected);
      if (
        !result.removedTriangles ||
        result.removedTriangles >= previous ||
        countOpenSeams(surfaces, result.surfaces, selected) ||
        stripMesh(result.surfaces, G.Lower).shells.length !== 1
      )
        return;
      previous = result.removedTriangles;
    }
  }
  return {
    surfaces,
    cuts: plan,
    repairs: [
      {
        kind: 'base-cap',
        shells: [mesh.shells[0].id],
        triangles: cap.indices.length / 3,
        contact: 'welded-plume',
      },
    ],
  };
}
