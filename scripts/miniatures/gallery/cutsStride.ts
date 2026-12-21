/**
 * Retry the common side wall of a striding biped as one change. Never
 * widen a single limb into the opposite limb's region.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ILegChain } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { retryArticulatedShoe } from './cutsAnkle';
import { retryJoinedKnees, retryKnees } from './cutsLegKnee';
import { nestedLeg, retryLegSeams } from './cutsLegSeams';
import { clearQuadCaps } from './cutsQuadCaps';
import { crossedHindFeet, lowerQuadKnee } from './cutsQuadLegs';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { stripMesh } from './stripMesh';
import { closedCascade } from './verifySections';

/** A narrow gap between bent shins can disappear in the vertex samples.
 * Require that the complete low shells divide front to back, while every
 * shell of each leg (including its knee guards) is selectable laterally.
 * A centered pelvis touching the bearing is the only allowed remainder. */
function crossedStride(
  surfaces: readonly IMiniatureSurface[],
  chains: readonly ILegChain[],
  cuts: ISectionCut[],
  unit: number,
  check: (cut: ISectionCut) => readonly string[],
): ISectionCut[] {
  // Rigid prints also carry arms and shoulder equipment on this group.
  if (!surfaces.some((s) => s.group === G.Upper)) return cuts;
  const limbs = chains.map((chain) => ({
    thigh: cuts.find((c) => c.section === chain.thigh)!,
    shin: cuts.find((c) => c.section === chain.shin)!,
    foot: cuts.find((c) => c.section === chain.foot)!,
  }));
  if (
    limbs.some(
      ({ thigh, shin, foot }) =>
        !thigh ||
        !shin ||
        !foot ||
        [shin, foot].some((c) => !c.clipBounds || c.plane.normal[2] !== -1),
    )
  )
    return cuts;
  const mesh = stripMesh(surfaces, G.Lower);
  const { lo, hi } = groupBounds(surfaces, G.Lower);
  const knee = Math.min(...limbs.map((l) => l.shin.plane.point[2]));
  const low = mesh.shells.filter((s) => s.lo[2] < knee - 2 * unit);
  const high = mesh.shells.filter((s) => !low.includes(s));
  const pelvis = high.filter((s) => s.lo[0] <= 0 && s.hi[0] >= 0);
  if (
    !pelvis.length ||
    pelvis.some((s) => s.hi[2] !== hi[2] || s.lo[2] <= knee)
  )
    return cuts;
  const halves = [-1, 1].map((sign) => {
    const own = mesh.shells.filter(
      (s) => !pelvis.includes(s) && sign * (s.lo[0] + s.hi[0]) > 0,
    );
    const shank = own.filter((s) => low.includes(s));
    return {
      sign,
      own,
      shank,
      back: Math.min(...shank.map((s) => s.lo[1])),
      front: Math.max(...shank.map((s) => s.hi[1])),
    };
  });
  const [left, right] = halves;
  if (
    left.own.length + right.own.length + pelvis.length !== mesh.shells.length ||
    halves.some(
      ({ shank }, i) =>
        !shank.some((s) => s.lo[2] < limbs[i].foot.plane.point[2]),
    ) ||
    Math.max(...left.shank.map((s) => s.hi[0])) <=
      Math.min(...right.shank.map((s) => s.lo[0]))
  )
    return cuts;
  const back = Math.min(left.front, right.front);
  const front = Math.max(left.back, right.back);
  if (back >= front) return cuts;
  const y = (back + front) / 2;
  // Stay below the lowest raised guard, even if it overhangs the other shank.
  const ceiling = Math.min(...high.map((s) => s.lo[2])) - unit / 2;
  const moved = new Map<ISectionCut, ISectionCut>();
  for (const [i, { thigh, shin, foot }] of limbs.entries()) {
    const { sign, own, shank } = halves[i];
    const whole: ISectionCut = {
      section: thigh.section,
      group: G.Lower,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: { point: [sign * unit, 0, 0], normal: [sign, 0, 0] },
      bounds: { lo, hi },
    };
    if (!selectsExactly(surfaces, mesh, whole, own) || check(whole).length)
      return cuts;
    const bounds: ISectionCutBounds =
      halves[i].front < y
        ? { lo, hi: [hi[0], y, hi[2]] }
        : { lo: [lo[0], y, lo[2]], hi };
    const level = Math.min(ceiling, shin.plane.point[2]);
    if (level <= foot.plane.point[2] || !shank.some((s) => s.hi[2] > level))
      return cuts;
    const calf: ISectionCut = {
      ...shin,
      bounds,
      plane: { point: [0, 0, level], normal: [0, 0, -1] },
    };
    const shoe = { ...foot, bounds };
    if (check(calf).length || check(shoe).length) return cuts;
    moved.set(thigh, whole);
    moved.set(shin, calf);
    moved.set(foot, shoe);
  }
  return cuts.map((c) => moved.get(c) ?? c);
}

/** Keep at least half the clearance to every face touching either sole.
 * A triangle spanning the divider leaves no room for a move. */
function soleClearance(
  surfaces: readonly IMiniatureSurface[],
  ankle: number,
  divider: number,
  side?: ISectionCutBounds,
  direction = 0,
) {
  let back = -Infinity,
    front = Infinity;
  for (const { group, positions: p, indices } of surfaces) {
    if (group !== G.Lower) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const a = 3 * indices[i],
        b = 3 * indices[i + 1],
        c = 3 * indices[i + 2];
      if (Math.min(p[a + 2], p[b + 2], p[c + 2]) > ankle) continue;
      if (
        side &&
        (Math.max(p[a], p[b], p[c]) < side.lo[0] ||
          Math.min(p[a], p[b], p[c]) > side.hi[0])
      )
        continue;
      const lo = Math.min(p[a + 1], p[b + 1], p[c + 1]);
      const hi = Math.max(p[a + 1], p[b + 1], p[c + 1]);
      if (hi < divider) back = Math.max(back, hi);
      else if (lo > divider) front = Math.min(front, lo);
      else return 0;
    }
  }
  if (!Number.isFinite(front - back)) return 0;
  if (direction) return (direction > 0 ? front - divider : divider - back) / 2;
  return Math.min(front - divider, divider - back) / 2;
}

/** Resolve a wall through a rigid quad's flank on both sides of the
 * boundary together. The foot contacts and joint heights stay fixed. */
function quadStride(
  body: readonly IMiniatureSurface[],
  chains: readonly ILegChain[],
  cuts: ISectionCut[],
  unit: number,
  check: (cut: ISectionCut) => readonly string[],
) {
  const rows = chains.map(({ thigh, shin, foot }) =>
    [thigh, shin, foot].map((id) => cuts.find((c) => c.section === id)!),
  );
  const eligible = (row: ISectionCut[]) =>
    row.every(
      (c) =>
        c?.group === G.Lower &&
        c.bounds &&
        c.clipBounds &&
        c.mode === SectionCutMode.CLIP_AND_CAP &&
        c.plane.normal[2] === -1 &&
        (!check(c).length || openSeamOnly(c, check)),
    );
  const moved = new Map<ISectionCut, ISectionCut>();
  if (rows.every(eligible)) {
    const knee = Math.min(...rows.map((row) => row[1].plane.point[2]));
    const rear = crossedHindFeet(body, rows.slice(2), knee, check);
    if (rear) for (const [cut, trial] of rear) moved.set(cut, trial);
  }
  for (const row of rows) {
    if (!eligible(row) || moved.has(row[0])) continue;
    const calf = lowerQuadKnee(body, row, check);
    if (calf) moved.set(row[1], calf);
  }
  for (const i of [0, 1]) {
    const pair = [rows[i], rows[i + 2]];
    if (
      !pair.every(eligible) ||
      pair.flat().some((c) => moved.has(c)) ||
      !pair.some(
        (row) => check(row[0]).length || !closedCascade(body, row, row[0]),
      )
    )
      continue;
    const side = pair[0][0].bounds!;
    const divider = side.lo[1];
    if (
      !pair.every((row, j) =>
        row.every(
          (c) =>
            c.bounds!.lo[0] === side.lo[0] &&
            c.bounds!.hi[0] === side.hi[0] &&
            (j ? c.bounds!.hi : c.bounds!.lo)[1] === divider,
        ),
      )
    )
      continue;
    const ankle = Math.max(...pair.map((row) => row[2].plane.point[2]));
    const span = Math.min(
      ...pair.map(([t]) => t.bounds!.hi[1] - t.bounds!.lo[1]),
    );
    const room = [-1, 1].map((sign) =>
      soleClearance(body, ankle, divider, side, sign),
    );
    for (const step of [0.125, -0.125, 1, -1, 3, -3, 5, -5]) {
      const shift = step * unit;
      if (Math.abs(shift) > Math.min(span / 5, room[step > 0 ? 1 : 0]))
        continue;
      const revised = pair.map((row, j) =>
        row.map((c) => {
          const key = j ? 'hi' : 'lo';
          const edge: [number, number, number] = [...c.bounds![key]];
          edge[1] += shift;
          return { ...c, bounds: { ...c.bounds!, [key]: edge } };
        }),
      );
      if (
        revised.some(
          (row) =>
            row.some((c) => check(c).length) ||
            !nestedLeg(body, row[1], [row[2]]) ||
            !nestedLeg(body, row[0], row.slice(1)),
        )
      )
        continue;
      pair.forEach((row, j) =>
        row.forEach((c, k) => moved.set(c, revised[j][k])),
      );
      break;
    }
  }
  for (const row of rows) {
    const adjusted = row.map((c) => moved.get(c) ?? c);
    clearQuadCaps(body, adjusted, unit, check);
    adjusted.forEach((c, i) => {
      if (c !== row[i]) moved.set(row[i], c);
    });
  }
  return moved.size ? cuts.map((c) => moved.get(c) ?? c) : cuts;
}

export function retryStride(
  surfaces: readonly IMiniatureSurface[],
  chains: readonly ILegChain[],
  cuts: ISectionCut[],
  unit: number,
  check: (cut: ISectionCut) => readonly string[],
  retry: (cut: ISectionCut) => ISectionCut,
): ISectionCut[] {
  if (chains.length === 4)
    return surfaces.some((s) => s.group === G.Upper)
      ? retryKnees(surfaces, chains, cuts, check)
      : quadStride(surfaces, chains, cuts, unit, check);
  if (chains.length !== 2) return cuts;
  const sides = chains.map(({ thigh, shin, foot }) =>
    cuts.filter((c) => [thigh, shin, foot].includes(c.section)),
  );
  if (
    sides.some(
      (side) =>
        side.length !== 3 || side.some((c) => c.group !== G.Lower || !c.bounds),
    )
  )
    return cuts;
  const legs = sides.flat();
  const failed = legs.filter((c) => check(c).length);
  if (
    failed.some((c) => check(c).some((issue) => !issue.startsWith('cut-open:')))
  )
    return cuts;
  const repaired = retryLegSeams(surfaces, chains, cuts, check);
  if (repaired) return repaired;
  if (failed.length === 1) {
    const shoe = retryArticulatedShoe(surfaces, chains, cuts, failed[0], check);
    if (shoe) return cuts.map((c) => (c === failed[0] ? shoe : c));
  }
  if (failed.length < 2) return retryKnees(surfaces, chains, cuts, check);
  const lateral = sides[0][0].bounds!.hi[0];
  if (
    sides[0].every((c) => c.bounds!.hi[0] === lateral) &&
    sides[1].every((c) => c.bounds!.lo[0] === lateral)
  )
    return (
      retryJoinedKnees(surfaces, sides, cuts, check) ??
      crossedStride(surfaces, chains, cuts, unit, check)
    );
  const [back, front] = sides.sort(
    (a, b) => a[0].bounds!.lo[1] - b[0].bounds!.lo[1],
  );
  const divider = back[0].bounds!.hi[1];
  if (
    !back.every((c) => c.bounds!.hi[1] === divider) ||
    !front.every((c) => c.bounds!.lo[1] === divider)
  )
    return cuts;

  const ankle = Math.min(
    ...legs
      .filter((c) => chains.some((l) => l.foot === c.section))
      .map((c) => c.plane.point[2]),
  );
  const distance = Math.min(3 * unit, soleClearance(surfaces, ankle, divider));
  if (!distance) return cuts;
  const shellDigest = (cut: ISectionCut) =>
    surfaceDigest(segmentBodySurfaces(surfaces, [cut.section], [cut]).surfaces);

  for (const y of [divider + distance, divider - distance]) {
    const moved = new Map<ISectionCut, ISectionCut>();
    for (const cut of legs) {
      const side = back.includes(cut) ? 'hi' : 'lo';
      const edge: [number, number, number] = [...cut.bounds![side]];
      edge[1] = y;
      const candidate = { ...cut, bounds: { ...cut.bounds!, [side]: edge } };
      const trial = failed.includes(cut) ? retry(candidate) : candidate;
      if (check(trial).length) break;
      // A centroid on the other side of a shifted wall could drop a
      // different shell despite a clean contour. Require identical geometry.
      if (
        cut.mode === SectionCutMode.REMOVE_SHELLS &&
        shellDigest(trial) !== shellDigest(cut)
      )
        break;
      moved.set(cut, trial);
    }
    if (moved.size === legs.length) return cuts.map((c) => moved.get(c) ?? c);
  }
  return cuts;
}
