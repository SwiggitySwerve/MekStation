/**
 * A crown sits behind the visor of an articulated quad. Resolve its
 * stacked sockets and keep the tilted launcher backing out of the head.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { galleryEyes } from './stripMesh';
import { createSectionGeometryCheck } from './verifySections';

/** Both detail levels must agree on the lower guns' long envelopes.
 * Only the short upper guns have independently measured axes. */
export function crownMounts(paired: readonly IRemoval[]):
  | {
      center: IRemoval;
      face: NonNullable<IRemoval['face']>;
      lower: readonly IRemoval[];
    }
  | undefined {
  if (paired.length !== 5 || paired.some((p) => p.rear || p.kind !== 'shell'))
    return;
  const center = paired.find((p) => p.location === L.CENTER_TORSO);
  const face = center?.face;
  if (
    !center ||
    center.openings !== 15 ||
    face?.wells?.length !== 15 ||
    face.projected ||
    face.frame.forward[2] <= 0
  )
    return;
  const lower: IRemoval[] = [];
  for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
    const roots = paired.filter((r) => r.location === location);
    if (roots.length !== 2 || roots.some((r) => r.openings)) return;
    const [low, high] = roots.sort((a, b) => a.center[2] - b.center[2]);
    const profile = low.envelope;
    if (
      low.axis ||
      !profile ||
      profile.twin ||
      profile.reach <= 2 * Math.max(profile.height, profile.width) ||
      !high.axis ||
      high.axis.frame.forward[1] < 0.99 ||
      high.axis.reach >= high.height / 2 ||
      Math.abs(low.center[0] - high.center[0]) > low.width * 0.1 ||
      low.center[2] + low.height / 2 >= high.center[2] - high.height / 2 ||
      Math.abs(high.center[0] - center.center[0]) <=
        face.width / 2 + high.width / 2
    )
      return;
    lower.push(low);
  }
  const [left, right] = lower;
  if (
    left.center[0] >= 0 ||
    right.center[0] <= 0 ||
    left.center.some(
      (v, i) =>
        Math.abs((i === 0 ? -v : v) - right.center[i]) >
        0.01 * Math.min(left.width, right.width),
    )
  )
    return;
  return { center, face, lower };
}

export function registerCrownHead(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): readonly ISectionCut[] {
  const crown = crownMounts(paired);
  if (!crown) return cuts;
  const heads = cuts.filter((c) => c.section === S.HEAD);
  const [head] = heads;
  if (
    heads.length !== 1 ||
    head.group !== G.Upper ||
    head.mode !== Mode.CLIP_AND_CAP ||
    !head.clipBounds ||
    !head.bounds ||
    head.plane.normal[1] !== 1
  )
    return cuts;
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  const { center, face } = crown;
  const { lo, hi } = head.bounds;
  const lip = applyFrame(face.frame, [0, 0, -face.height / 2]);
  if (
    !eye.has ||
    headGroup !== G.Upper ||
    eye.hi[2] >= lip[2] ||
    eye.lo[1] <= lip[1] ||
    center.center[1] <= head.plane.point[1] ||
    center.center.some((v, i) => v < lo[i] || v > hi[i])
  )
    return cuts;
  // Bound the head in the vertical gap between glass and launcher.
  const candidate: ISectionCut = {
    ...head,
    bounds: { lo, hi: [hi[0], hi[1], (eye.hi[2] + lip[2]) / 2] },
  };
  if (createSectionGeometryCheck(body)(candidate).length) return cuts;
  return cuts.map((c) => (c === head ? candidate : c));
}
