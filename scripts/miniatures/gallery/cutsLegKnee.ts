/**
 * A calf can cross the center wall, or a one-piece leg can have open edges
 * on opposite sides of the knee. Prove each change against the whole leg.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ILegChain } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { forkedKnee } from './cutsLegFork';
import { legContacts, selectLegShells, nestedLeg } from './cutsLegSeams';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { stripMesh, type IStripMesh } from './stripMesh';

type Body = readonly IMiniatureSurface[];
type Check = (c: ISectionCut) => readonly string[];
type Shell = IStripMesh['shells'][number];
interface IKnee {
  readonly thigh: ISectionCut;
  readonly shin: ISectionCut;
  readonly foot: ISectionCut;
  readonly span: number;
}

/** Prove the complete thigh selection from the original print. A knee
 * guard may straddle the joint. Keep it if it stays attached to the thigh,
 * and take only the connected calf that reaches from the knee to the shoe. */
function separateCalf(
  body: Body,
  mesh: IStripMesh,
  { thigh, shin, foot }: IKnee,
  check: Check,
  quad: boolean,
): [ISectionCut, ISectionCut] | undefined {
  if (thigh.mode !== Mode.REMOVE_SHELLS) return;
  const { lo, hi } = thigh.bounds!;
  const hip = thigh.plane.point[2],
    knee = shin.plane.point[2],
    ankle = foot.plane.point[2];
  const limb = mesh.shells.filter(
    (s) =>
      s.lo[2] + s.hi[2] < 2 * hip &&
      [0, 1].every((q) => {
        const mid = (s.hi[q] + s.lo[q]) / 2;
        return mid > lo[q] && mid < hi[q];
      }),
  );
  const mid = (knee + ankle) / 2;
  const calf = limb.filter((s) => s.lo[2] < mid);
  const upper = limb.filter((s) => !calf.includes(s));
  const rest = mesh.shells.filter((s) => !limb.includes(s));
  if (
    !rest.length ||
    !calf.some((s) => s.lo[2] < ankle) ||
    !calf.some((s) => s.hi[2] > knee) ||
    calf.some(
      (s) =>
        s.hi[2] >= hip || s.triangles.some((t) => mesh.protectedFaces.has(t)),
    ) ||
    !selectsExactly(body, mesh, thigh, limb)
  )
    return;
  const { touches, component } = legContacts(mesh);
  if (component(calf[0], calf).length !== calf.length) return;
  if (quad && !upper.length)
    return forkedKnee(body, mesh, thigh, shin, calf, rest, check);
  if (
    !upper.some((s) => s.hi[2] > hip) ||
    component(upper[0], upper).length !== upper.length ||
    !upper.some((s) => rest.some((t) => touches(s, t))) ||
    !upper.some((s) => calf.some((t) => touches(s, t))) ||
    calf.some((s) => rest.some((t) => touches(s, t)))
  )
    return;
  const lower = selectLegShells(
    body,
    mesh,
    shin,
    calf,
    shin.bounds!,
    ankle,
    check,
  );
  if (lower) return [thigh, lower];
}

/** A slight tilt about the center of a single shank can avoid two open
 * flanges. Keep four fifths of both joint spacings. No adjacent shell may
 * enter the plane, whether it belongs to the belly, the foot or a guard. */
function* kneePlanes(
  mesh: IStripMesh,
  { shin, span }: IKnee,
): Generator<ISectionCut> {
  const { lo, hi } = shin.bounds!;
  const knee = shin.plane.point[2];
  const near = mesh.shells.filter((s) =>
    [0, 1].every((q) => s.lo[q] <= hi[q] && s.hi[q] >= lo[q]),
  );
  const crossing = near.filter((s) => s.lo[2] <= knee && s.hi[2] >= knee);
  if (crossing.length !== 1) return;
  const [calf] = crossing;
  if (
    [0, 1].some((q) => calf.lo[q] < lo[q] || calf.hi[q] > hi[q]) ||
    calf.lo[2] >= knee - span / 5 ||
    calf.hi[2] <= knee + span / 5 ||
    calf.triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return;
  const rest = near.filter((s) => s !== calf);
  const trial = (
    axis: 0 | 1,
    shift: number,
    slope: number,
  ): ISectionCut | undefined => {
    const center = (calf.lo[axis] + calf.hi[axis]) / 2;
    const at = (x: number) => knee + shift + slope * (x - center);
    const hits = (s: Shell) => {
      const a = at(s.lo[axis]),
        b = at(s.hi[axis]);
      return s.hi[2] < knee
        ? s.hi[2] >= Math.min(a, b)
        : s.lo[2] <= Math.max(a, b);
    };
    if (rest.some(hits)) return;
    const point: [number, number, number] = [0, 0, knee + shift];
    const length = Math.hypot(1, slope);
    const normal: [number, number, number] = [0, 0, -1 / length];
    point[axis] = center;
    normal[axis] = slope / length;
    return { ...shin, plane: { point, normal } };
  };
  for (const s of [1, -1]) {
    const height = trial(0, (s * span) / 5, 0);
    if (height) yield height;
  }
  for (const fraction of [0.05, 0.1, 0.15, 0.2]) {
    for (const axis of [0, 1] as const) {
      const slope = (2 * fraction * span) / (calf.hi[axis] - calf.lo[axis]);
      if (slope > 0.125) continue;
      for (const direction of [-1, 1]) {
        const tilted = trial(axis, 0, direction * slope);
        if (tilted) yield tilted;
      }
    }
  }
}

/** A welded pelvis can join both calves across the same knee height.
 * Only move a pair of failed knees together, where the two lower legs
 * have daylight between them. Keep at least two thirds of each shank. */
export function retryJoinedKnees(
  body: Body,
  sides: ISectionCut[][],
  cuts: ISectionCut[],
  check: Check,
): ISectionCut[] | undefined {
  const [[, left, foot], [, right, other]] = sides;
  const knee = left.plane.point[2],
    ankle = foot.plane.point[2];
  if (
    !body.some((s) => s.group === G.Upper) ||
    knee <= ankle ||
    right.plane.point[2] !== knee ||
    other.plane.point[2] !== ankle ||
    sides.some(
      ([thigh, shin, shoe]) =>
        thigh.plane.point[2] <= knee ||
        [thigh, shin, shoe].some(
          (c) => !c.clipBounds || c.plane.normal[2] !== -1,
        ) ||
        check(thigh).length ||
        check(shoe).length ||
        !openSeamOnly(shin, check),
    )
  )
    return;
  const { shells, positions: p, indices } = stripMesh(body, G.Lower);
  if (shells.length !== 1) return;
  const wall = left.bounds!.hi[0];
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i],
      b = 3 * indices[i + 1],
      c = 3 * indices[i + 2];
    if (
      Math.min(p[a + 2], p[b + 2], p[c + 2]) <= knee &&
      Math.min(p[a], p[b], p[c]) <= wall &&
      Math.max(p[a], p[b], p[c]) >= wall
    )
      return;
  }
  for (const fraction of [1 / 8, 1 / 4, 1 / 3]) {
    const z = knee - (knee - ankle) * fraction;
    const plane = { point: [0, 0, z] as const, normal: left.plane.normal };
    const pair = sides.map(([, shin]) => ({ ...shin, plane }));
    if (
      sides.every(
        ([thigh, , shoe], i) =>
          !check(pair[i]).length &&
          nestedLeg(body, pair[i], [shoe]) &&
          nestedLeg(body, thigh, [pair[i], shoe]),
      )
    )
      return cuts.map((c) =>
        c === left ? pair[0] : c === right ? pair[1] : c,
      );
  }
}

export function retryKnees(
  body: Body,
  chains: readonly ILegChain[],
  cuts: ISectionCut[],
  check: Check,
): ISectionCut[] {
  if (
    (chains.length !== 2 && chains.length !== 4) ||
    !body.some((s) => s.group === G.Upper)
  )
    return cuts;
  const moved = new Map<ISectionCut, ISectionCut>();
  let mesh: IStripMesh | undefined;
  for (const l of chains) {
    const [thigh, shin, foot] = [l.thigh, l.shin, l.foot].map(
      (id) => cuts.find((c) => c.section === id)!,
    );
    if (
      !shin ||
      !openSeamOnly(shin, check) ||
      !shin.clipBounds ||
      [thigh, shin, foot].some(
        (c) => !c?.bounds || c.group !== G.Lower || c.plane.normal[2] !== -1,
      ) ||
      check(thigh).length ||
      check(foot).length
    )
      continue;
    const knee = shin.plane.point[2];
    const span = Math.min(
      thigh.plane.point[2] - knee,
      knee - foot.plane.point[2],
    );
    if (span <= 0) continue;
    mesh ??= stripMesh(body, G.Lower);
    const row = { thigh, shin, foot, span };
    const accepts = (candidate: ISectionCut, parent = thigh) =>
      !check(candidate).length &&
      nestedLeg(body, candidate, [foot]) &&
      nestedLeg(body, parent, [candidate, foot]);
    const whole = separateCalf(body, mesh, row, check, chains.length === 4);
    if (whole && accepts(whole[1], whole[0])) {
      moved.set(thigh, whole[0]);
      moved.set(shin, whole[1]);
      continue;
    }
    for (const trial of kneePlanes(mesh, row))
      if (accepts(trial)) {
        moved.set(shin, trial);
        break;
      }
  }
  return moved.size ? cuts.map((c) => moved.get(c) ?? c) : cuts;
}
