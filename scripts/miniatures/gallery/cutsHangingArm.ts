/**
 * A welded shoulder can overhang a hanging arm that angles away from the
 * torso. Use the open space under the shoulder instead of splitting the
 * arm lengthwise. Its surface details carry no weapon attribution.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  IMiniatureSurface,
  MiniatureLevel,
} from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { retainsStump } from './cutsNested';
import { galleryBounds } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];
const sides = [
  [-1, S.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_HAND],
  [1, S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, S.RIGHT_HAND],
] as const;
const lean = 0.2;

/** Project every triangle below the proposed joint, including the two
 * edge intersections when the triangle straddles it. A shared gap must
 * be empty on both sides of both prints, even on long simplified faces. */
function armGap(
  body: Body,
  sign: number,
  top: number,
  slope: number,
  height: number,
) {
  const spans: [number, number][] = [];
  const inner = height * 0.13,
    outer = height * 0.22;
  for (const { group, positions: p, indices } of body) {
    if (group !== G.Upper) continue;
    for (let i = 0; i < indices.length; i += 3) {
      let lo = Infinity,
        hi = -Infinity;
      for (let j = 0; j < 3; j++) {
        const a = indices[i + j] * 3,
          b = indices[i + ((j + 1) % 3)] * 3;
        const u = p[a + 2] - top,
          v = p[b + 2] - top;
        if (u <= 0) {
          const x = sign * p[a] + slope * u;
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
        if (u <= 0 !== v <= 0) {
          const x = sign * (p[a] + ((p[b] - p[a]) * u) / (u - v));
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
      }
      if (hi >= inner && lo <= outer) spans.push([lo, hi]);
    }
  }
  let end = -Infinity;
  let gap: [number, number] | undefined;
  for (const [lo, hi] of spans.sort((a, b) => a[0] - b[0])) {
    if (end >= inner && lo - end > height / 300) {
      if (gap !== undefined) return;
      gap = [end, lo];
    }
    end = Math.max(end, hi);
  }
  return gap;
}

export interface IHangingArms {
  readonly body: Body;
  readonly top: number;
  readonly shoulder: number;
  readonly elbow: number;
  readonly distal: number;
}

export function pairedHangingArms(
  studio: Body,
  board: Body,
): Readonly<Record<MiniatureLevel, IHangingArms>> | undefined {
  const { floor, height } = galleryBounds(studio);
  const low = galleryBounds(board);
  if (
    !Number.isFinite(height) ||
    height <= 0 ||
    height !== low.height ||
    floor !== low.floor
  )
    return;
  // Search just above the quarter-height seam, clear of the molded detail
  // on the upper arm. Below the elbow a vertical divider suffices.
  const top = floor + height * (0.75 + 1 / 400),
    elbow = floor + height * 0.65;
  const commonGap = (z: number, slope: number) => {
    let inner = -Infinity,
      outer = Infinity;
    for (const body of [studio, board])
      for (const [sign] of sides) {
        const span = armGap(body, sign, z, slope, height);
        if (!span) return;
        inner = Math.max(inner, span[0]);
        outer = Math.min(outer, span[1]);
      }
    if (outer - inner > height / 300) return (inner + outer) / 2;
  };
  const shoulder = commonGap(top, lean);
  const distal = commonGap(elbow, 0);
  if (!shoulder || !distal || distal <= shoulder) return;
  const profile = (body: Body): IHangingArms => ({
    body,
    top,
    shoulder,
    elbow,
    distal,
  });
  return { studio: profile(studio), board: profile(board) };
}

export function fitHangingArms(
  body: Body,
  cuts: Cuts,
  profile?: IHangingArms,
): Cuts {
  if (!profile || profile.body !== body) return cuts;
  const { shoulder, top, elbow, distal } = profile;
  const { upper } = galleryBounds(body);
  const check = createSectionGeometryCheck(body);
  const changes = new Map<ISectionCut, ISectionCut>();
  for (const [sign, t, a, f, h] of sides) {
    const [torso, arm, forearm, hand] = [t, a, f, h].map((id) => {
      const matches = cuts.filter((c) => c.section === id);
      return matches.length === 1 ? matches[0] : undefined;
    });
    if (
      !torso ||
      !arm ||
      !forearm?.bounds ||
      !hand?.bounds ||
      [torso, arm, forearm, hand].some(
        (c) => c.group !== G.Upper || c.mode !== Mode.CLIP_AND_CAP,
      ) ||
      arm.bounds ||
      arm.plane.normal[0] !== sign ||
      torso.plane.normal[0] !== sign ||
      sign * torso.plane.point[0] >= shoulder ||
      sign * arm.plane.point[0] <= distal ||
      forearm.plane.point[2] > elbow ||
      hand.plane.point[2] >= forearm.plane.point[2] ||
      [forearm, hand].some((c) => !c.clipBounds || c.plane.normal[2] !== -1)
    )
      return cuts;
    const root: ISectionCut = {
      ...arm,
      plane: { point: [sign * shoulder, 0, top], normal: [sign, 0, lean] },
      bounds: { lo: upper.lo, hi: [upper.hi[0], upper.hi[1], top] },
      clipBounds: true,
    };
    const widen = (cut: ISectionCut): ISectionCut => {
      const { lo, hi } = cut.bounds!;
      const x = sign * distal;
      return {
        ...cut,
        plane: { ...cut.plane, point: [x, 0, cut.plane.point[2]] },
        bounds:
          sign > 0
            ? { lo: [x, lo[1], lo[2]], hi }
            : { lo, hi: [x, hi[1], hi[2]] },
      };
    };
    const lower = widen(forearm),
      wrist = widen(hand);
    const chain = [torso, root, lower, wrist];
    if (
      chain.some(
        (c, i) =>
          check(c).length ||
          !closedCascade(body, chain, c, C.BIPED) ||
          (i < chain.length - 1 && !retainsStump(body, c, chain.slice(i + 1))),
      )
    )
      return cuts;
    changes.set(arm, root);
    changes.set(forearm, lower);
    changes.set(hand, wrist);
  }
  return cuts.map((c) => changes.get(c) ?? c);
}
