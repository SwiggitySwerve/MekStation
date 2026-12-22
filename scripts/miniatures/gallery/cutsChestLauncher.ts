/**
 * A centered vertical missile plate can extend into a low cockpit box.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { backs, frontFace } from './stripCandidates';

/** Keep the backing with the chest only when every measured well sits on
 * the same continuous hull plane. Split the space between lip and glass
 * evenly, and require the new head cut to close and take the full visor. */
export function protectChestLauncher(
  mesh: IStripMesh,
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  eye: ISectionCutBounds,
  check: (cut: ISectionCut) => readonly string[],
): readonly ISectionCut[] {
  const heads = cuts.filter((c) => c.section === S.HEAD);
  const [head] = heads;
  const roots = paired.filter((r) => r.location === L.CENTER_TORSO && !r.rear);
  const [r] = roots;
  if (
    heads.length !== 1 ||
    !head.clipBounds ||
    !head.bounds ||
    head.group !== mesh.group ||
    head.mode !== SectionCutMode.CLIP_AND_CAP ||
    head.plane.normal[1] !== 1 ||
    roots.length !== 1 ||
    r.kind !== 'shell' ||
    !r.openings ||
    !r.reach ||
    !r.face?.wells ||
    r.face.wells.length !== r.openings ||
    paired.some((p) => p.location === L.HEAD)
  )
    return cuts;
  const { face } = r;
  const { lo, hi } = head.bounds;
  if (
    face.projected ||
    face.ramp ||
    face.height < 2 * face.width ||
    r.reach >= face.width ||
    face.frame.forward[1] < 0.999 ||
    Math.abs(r.center[0]) >= face.width / 2 ||
    r.center[1] <= head.plane.point[1] ||
    r.center[2] >= lo[2] ||
    !isPodProfile(face)
  )
    return cuts;
  const rim = face.outline.map(([x, z]) => applyFrame(face.frame, [x, 0, z]));
  const top = Math.max(...rim.map((p) => p[2]));
  if (
    top <= lo[2] ||
    top + face.width / 2 >= eye.lo[2] ||
    rim.some(([x]) => x <= lo[0] || x >= hi[0])
  )
    return cuts;
  const hull = mesh.shells.find((s) => backs(mesh, s, r));
  if (!hull || hull.lo[0] >= lo[0] || hull.hi[0] <= hi[0]) return cuts;
  for (const w of face.wells!) {
    const [x, y, z] = applyFrame(face.frame, [w.x, -r.reach, w.z]);
    const hit = frontFace(mesh, undefined, x, z, 1);
    if (
      w.extension ||
      hit.shell !== hull.id ||
      Math.abs(y - hit.depth) > w.radius / 20
    )
      return cuts;
  }
  const floor = (top + eye.lo[2]) / 2;
  const trial: ISectionCut = {
    ...head,
    bounds: { lo: [lo[0], lo[1], floor], hi },
  };
  return check(trial).length ? cuts : cuts.map((c) => (c === head ? trial : c));
}
