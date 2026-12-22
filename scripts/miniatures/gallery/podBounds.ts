/**
 * Keep an angled, independently measured launcher on its owner's side of
 * the shoulder cut. A generic shoulder can bisect a tall shoulder rack.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { registerDiamondShoulders } from './diamondShoulders';
import { registerForearmArray } from './forearmArray';
import { createSectionGeometryCheck } from './verifySections';

function span(root: IRemoval, sign: number) {
  const { face, center, width } = root;
  if (!face)
    return [sign * center[0] - width / 2, sign * center[0] + width / 2];
  return face.outline.map(
    ([x, z]) => sign * applyFrame(face.frame, [x, 0, z])[0],
  );
}

/** A second pair of guns well below the torso plates must not pull the
 * shoulder wall through the rack. Keep their complete footprints outside
 * the wall, including the wider of the two observed barrel diameters. */
export function lowerForearmGuns(paired: readonly IRemoval[]): IRemoval[] {
  if (paired.length !== 6) return [];
  const guns: IRemoval[] = [];
  for (const [arm, torso] of [
    [L.LEFT_ARM, L.LEFT_TORSO],
    [L.RIGHT_ARM, L.RIGHT_TORSO],
  ] as const) {
    const plate = paired.find((r) => r.location === torso);
    const stack = paired.filter((r) => r.location === arm);
    if (
      !plate ||
      plate.kind !== 'wells' ||
      plate.rear ||
      !plate.openings ||
      plate.face?.wells?.length !== plate.openings ||
      stack.length !== 2 ||
      stack.some(
        (r) =>
          r.kind !== 'trim' ||
          r.rear ||
          r.openings ||
          !r.axis ||
          r.center[2] + r.height / 2 >= plate.center[2] - plate.height / 2,
      )
    )
      return [];
    guns.push(...stack);
  }
  return guns;
}

export function registerPodShoulders(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): readonly ISectionCut[] {
  if (!paired.some((r) => r.face)) return cuts;
  const articulated = registerDiamondShoulders(body, cuts, paired);
  if (articulated) return articulated;
  const separate = lowerForearmGuns(paired).length > 0;
  const check = createSectionGeometryCheck(body);
  const result = registerForearmArray(body, cuts, paired).slice();
  for (const [sign, torso, limb, flank, arm, forearm, hand] of [
    [
      -1,
      L.LEFT_TORSO,
      L.LEFT_ARM,
      S.LEFT_TORSO,
      S.LEFT_UPPER_ARM,
      S.LEFT_FOREARM,
      S.LEFT_HAND,
    ],
    [
      1,
      L.RIGHT_TORSO,
      L.RIGHT_ARM,
      S.RIGHT_TORSO,
      S.RIGHT_UPPER_ARM,
      S.RIGHT_FOREARM,
      S.RIGHT_HAND,
    ],
  ] as const) {
    const index = cuts.findIndex((c) => c.section === arm);
    const shoulder = cuts[index];
    const side = cuts.find((c) => c.section === flank);
    if (
      !shoulder ||
      !side ||
      shoulder.mode !== SectionCutMode.CLIP_AND_CAP ||
      shoulder.plane.normal[0] !== sign ||
      side.plane.normal[0] !== sign
    )
      continue;
    const rows = paired.filter(
      (r) => r.location === torso || r.location === limb,
    );
    if (!rows.some((r) => r.face)) continue;
    const group = groupBounds(body, shoulder.group);
    const inside = Math.max(
      sign * side.plane.point[0],
      ...rows.filter((r) => r.location === torso).flatMap((r) => span(r, sign)),
    );
    const outside = Math.min(
      sign * (sign < 0 ? group.lo[0] : group.hi[0]),
      ...rows.filter((r) => r.location === limb).flatMap((r) => span(r, sign)),
    );
    const old = sign * shoulder.plane.point[0];
    if (inside >= outside || (inside < old && old < outside)) continue;
    // Prefer the original rack margin when the measured forearms sit below
    // it and wholly outside it. Never cross the inner edge of either gun.
    const full = (group.hi[0] - group.lo[0]) * 0.015;
    const margin = Math.min((outside - inside) / 2, full);
    const steps = [1, 0.75, 0.5, 0.25].map((f) => margin * f);
    if (separate && old <= inside && full > margin && inside + full < outside)
      steps.unshift(full);
    for (const step of steps) {
      const edge = sign * (old >= outside ? outside - step : inside + step);
      const changes = new Map<number, ISectionCut>();
      changes.set(index, {
        ...shoulder,
        plane: { ...shoulder.plane, point: [edge, 0, 0] },
      });
      for (const [i, cut] of cuts.entries()) {
        if (
          (cut.section !== forearm && cut.section !== hand) ||
          !cut.bounds ||
          !cut.clipBounds
        )
          continue;
        const { lo, hi } = cut.bounds;
        const bound = sign * (sign < 0 ? hi : lo)[0];
        if (bound > old && bound > sign * edge) continue;
        const adjusted: ISectionCut = {
          ...cut,
          bounds:
            sign < 0
              ? { lo, hi: [edge, hi[1], hi[2]] }
              : { lo: [edge, lo[1], lo[2]], hi },
        };
        changes.set(i, adjusted);
      }
      if (Array.from(changes.values()).some((c) => check(c).length)) continue;
      for (const [i, c] of changes) result[i] = c;
      break;
    }
  }
  return result;
}
