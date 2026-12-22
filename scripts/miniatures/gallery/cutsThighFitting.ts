/**
 * A whole-thigh selector can miss a separate frame fitting above its
 * height. Keep the fitting if any surviving part still supports it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { legChainsForConfiguration } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { nestedLeg } from './cutsLegSeams';
import { selectedShells, selectsExactly } from './cutsShell';
import { stripMesh } from './stripMesh';
import { shellTree } from './stripShellGeometry';
import { StripSupports } from './stripSupports';
import { attached } from './verifyFragments';
import { createSectionGeometryCheck } from './verifySections';

export function includeThighFitting(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  const mesh = stripMesh(body, G.Lower);
  const contacts = new StripSupports(mesh);
  const check = createSectionGeometryCheck(body);
  for (const { thigh, shin, foot } of legChainsForConfiguration(C.BIPED)) {
    const whole = cuts.find((c) => c.section === thigh);
    const below = cuts.filter((c) => c.section === shin || c.section === foot);
    if (
      !whole?.bounds ||
      whole.mode !== Mode.REMOVE_SHELLS ||
      whole.group !== G.Lower ||
      whole.plane.normal[2] !== -1 ||
      below.length !== 2
    )
      continue;
    const z = whole.plane.point[2];
    const parts = selectedShells(body, mesh, whole);
    const rest = mesh.shells.filter((s) => !parts.includes(s));
    const candidates = rest.filter((s) => {
      if (
        s.lo[2] <= z ||
        !inBounds(...s.lo, whole.bounds!) ||
        !inBounds(...s.hi, whole.bounds!) ||
        !s.triangles.every((t) => mesh.materialByTriangle[t] === M.Frame)
      )
        return false;
      const links = contacts.neighbors(s.id);
      if (links.length !== 1) return false;
      const joint = mesh.shells[links[0]];
      return (
        parts.includes(joint) &&
        joint.lo[2] < z &&
        inBounds(...s.lo, joint) &&
        inBounds(...s.hi, joint)
      );
    });
    if (candidates.length !== 1) continue;
    const [plate] = candidates;
    if (
      attached(shellTree(mesh, plate.id), G.Upper, body) ||
      rest.some((s) => s !== plate && contacts.embedded(plate.id, s.id))
    )
      continue;
    // Only the triangle-weighted centers matter for whole-shell loss.
    // Raising the selector may take this fitting and nothing else.
    const trial: ISectionCut = {
      ...whole,
      plane: { ...whole.plane, point: [0, 0, plate.hi[2]] },
    };
    if (
      selectsExactly(body, mesh, trial, [...parts, plate]) &&
      !check(trial).length &&
      nestedLeg(body, trial, below)
    )
      return cuts.map((c) => (c === whole ? trial : c));
  }
  return cuts;
}
