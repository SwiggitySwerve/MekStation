/**
 * Keep an independently identified roof pivot or optical collar on the
 * same side of the head cut as the visor.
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
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { roofCluster } from './headRotary';
import { backs, frontFace } from './stripCandidates';
import { onCenterRoof } from './stripCenterRoof';
import { galleryEyes } from './stripMesh';
import { createSectionGeometryCheck } from './verifySections';

export function registerHeadRotary(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  mesh: IStripMesh,
  paired: readonly IRemoval[],
): readonly ISectionCut[] {
  const root = paired.find((r) => r.location === L.HEAD);
  if (!root?.axis || root.rear) return cuts;
  const rotary =
    root.sleeveWells === 3 && root.stockPiece?.style === 'machine-gun.ams.s1';
  if (!rotary && root.kind !== 'trim') return cuts;
  const [head, ...others] = cuts.filter((c) => c.section === S.HEAD);
  if (
    !head?.bounds ||
    others.length ||
    head.mode !== Mode.CLIP_AND_CAP ||
    !head.clipBounds ||
    head.group !== G.Upper ||
    head.plane.normal[1] !== 1
  )
    return cuts;
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return cuts;
  const back = rotary
    ? roofCluster(mesh, eye)
    : mesh.shells.filter(
        (s) =>
          onCenterRoof(
            { kind: 'shell', shell: s.id, lo: s.lo, hi: s.hi },
            eye,
          ) && backs(mesh, s, root),
      );
  const { lo, hi } = head.bounds;
  if (
    back.length !== (rotary ? 4 : 1) ||
    !back.some((s) => inBounds(...root.center, s)) ||
    back.some(
      (s) =>
        s.lo[0] <= lo[0] ||
        s.hi[0] >= hi[0] ||
        s.lo[1] <= lo[1] ||
        s.hi[1] >= hi[1],
    )
  )
    return cuts;
  // Pivot the depth plane at the lower edge of the visor. A vertical
  // plane behind the carriage would also remove the upper chest.
  const pad = (eye.hi[0] - eye.lo[0]) * 0.005;
  const z = eye.lo[2];
  let slope = 1,
    y = head.plane.point[1];
  if (rotary) y = Math.min(y, ...back.map((s) => s.lo[1] + s.lo[2] - z));
  else {
    // Drop the exposed collar while preserving the chest below the
    // canopy. Its top edge meets the rear of the sloped armor first.
    const [s] = back;
    const rear = frontFace(
      mesh,
      { kind: 'shell', shell: s.id, lo: s.lo, hi: s.hi },
      root.center[0],
      s.hi[2],
      1,
    );
    slope = (y - rear.depth) / (s.lo[2] - z);
    if (!(slope > 0 && slope < 1)) return cuts;
  }
  y -= pad;
  const ny = rotary ? Math.SQRT1_2 : 1 / Math.hypot(1, slope);
  const top = Math.max(hi[2], ...back.map((s) => s.hi[2] + pad));
  const candidate: ISectionCut = {
    ...head,
    bounds: { lo, hi: [hi[0], hi[1], top] },
    plane: { point: [0, y, z], normal: [0, ny, slope * ny] },
  };
  if (
    paired.some(
      (r) =>
        r !== root &&
        inBounds(...r.center, candidate.bounds!) &&
        r.center[1] + slope * r.center[2] >= y + slope * z,
    ) ||
    createSectionGeometryCheck(body)(candidate).length
  )
    return cuts;
  return cuts.map((c) => (c === head ? candidate : c));
}
