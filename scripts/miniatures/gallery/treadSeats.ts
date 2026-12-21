/**
 * A QuadVee can carry a continuous track over its ankle, shin and knee.
 * Target a separate fixed bracket at each front axle. A track's own top
 * run still moves even where the thigh cut owns its triangles.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  HardpointFacing,
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  type ILegChain,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { fitShoulderBrackets } from './shoulderBrackets';

import { selectedShells, selectsExactly } from './cutsShell';
import { seatScene, type ISeatScene } from './seatProjection';
import {
  distance,
  makeSeat,
  patches,
  seatContact,
  type IChoice,
} from './seats';
import { frontFace } from './stripCandidates';
import { stripMesh, type IStripMesh } from './stripMesh';
import { span } from './stripShellGeometry';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Input = Parameters<typeof fitShoulderBrackets>[0];

function fitBracket(
  { cuts, paired, seats, stock, reference }: Input,
  { location, thigh, shin, foot }: ILegChain,
  scene: ISeatScene,
  mesh: IStripMesh,
) {
  const local = seats.filter((s) => s.location === location);
  const [seat] = local;
  if (
    local.length !== 1 ||
    seat.group !== G.Lower ||
    !seat.customOnly ||
    seat.facing !== HardpointFacing.FRONT ||
    seat.podFace ||
    seat.barrelFit ||
    seat.saddle ||
    seat.weaponLayouts ||
    seat.emptyCover ||
    paired.some((p) => p.location === location) ||
    stock.some((w) => w.location === location)
  )
    return;
  const prior = reference?.find((p) => p.id === seat.id);
  if (
    reference &&
    (prior?.section !== thigh || prior.anchor.rest.forward[1] !== 1)
  )
    return;
  const [hip, knee, ankle] = [thigh, shin, foot].map(
    (s) =>
      cuts.find(
        (c) =>
          c.section === s && c.group === G.Lower && c.plane.normal[2] === -1,
      )?.plane.point[2],
  );
  if (
    hip === undefined ||
    knee === undefined ||
    ankle === undefined ||
    hip <= knee ||
    knee <= ankle
  )
    return;
  const sign = location === L.FRONT_LEFT_LEG ? -1 : 1;
  const unit = scene.height / 50;

  // A single front shell spanning the foot and more than half a shin
  // above the knee distinguishes these tracks from the plated walkers.
  const belts = mesh.shells.filter(
    (s) =>
      s.lo[0] * sign > 0 &&
      s.hi[0] * sign > 0 &&
      s.hi[1] > 0 &&
      s.lo[1] > -unit &&
      s.lo[2] < ankle &&
      s.hi[2] > knee + (knee - ankle) / 2 &&
      span(s, 1) > span(s, 2) * 0.6,
  );
  if (belts.length !== 1) return;
  const [belt] = belts;
  const supports = mesh.shells.filter(
    (s) =>
      s !== belt &&
      s.lo[0] * sign > 0 &&
      s.hi[0] * sign > 0 &&
      s.lo[1] > 0 &&
      s.lo[2] > knee - unit &&
      s.lo[2] < hip &&
      s.hi[2] > hip &&
      s.lo.every((v, i) => v <= belt.hi[i] && s.hi[i] >= belt.lo[i]),
  );
  if (!supports.length) return;
  const view = scene.along(scene.view(false), true);
  const target = prior && seatContact(prior);
  const picks: IChoice[] = [];
  for (const c of patches(
    view,
    scene,
    location,
    [],
    seats.filter((s) => s !== seat),
    prior,
  )) {
    const { sample } = c,
      [x, y, z] = sample.at;
    if (
      sample.section !== thigh ||
      sample.incidence < 0.55 ||
      !supports.some((s) =>
        s.lo.every((v, i) => v <= sample.at[i] && s.hi[i] >= sample.at[i]),
      )
    )
      continue;
    // Prefer the leading edge of a bracket with room below the hip seam.
    // Between equivalent supports the outside one clears more of the tread.
    const score = target
      ? -distance(target, sample.at)
      : y +
        0.13 * Math.abs(x) +
        unit * sample.incidence -
        Math.max(0, z - hip + 2 * unit);
    picks.push({ ...c, score });
  }
  for (const choice of picks.sort((a, b) => b.score - a.score)) {
    const [x, y, z] = choice.sample.at;
    const hit = frontFace(mesh, undefined, x, z, 1);
    const bracket = supports.find((s) => s.id === hit.shell);
    if (!bracket || Math.abs(hit.depth - y) > unit * 0.001) continue;
    const scale =
      prior?.anchor.rest.scale ?? Math.min(0.75 * unit, span(bracket, 0) / 3);
    if (target && distance(target, choice.sample.at) > scale) return;
    const placed = makeSeat({ ...choice, scale }, seat.id);
    return { placed, bracket, belt, supports };
  }
}

/** The axle plates straddle the hip plane. Simplifying one plate can move
 * its centroid across that plane while its contact on the leg stays put.
 * Keep the original track and foot selection, adding only the seated plate
 * and its matching, separately cast partner on the same axle. */
function axleCut(
  { surfaces, cuts, geometry }: Input,
  mesh: IStripMesh,
  cut: ISectionCut,
  { bracket, belt, supports }: NonNullable<ReturnType<typeof fitBracket>>,
): ISectionCut {
  if (cut.mode !== SectionCutMode.REMOVE_SHELLS || !cut.bounds) return cut;
  const original = selectedShells(surfaces, mesh, cut);
  if (!original.includes(belt)) return cut;
  const height = span(bracket, 2);
  const width = span(bracket, 0);
  const plates = supports.filter(
    (s) =>
      Math.abs(s.lo[2] - bracket.lo[2]) < height * 0.05 &&
      Math.abs(s.hi[2] - bracket.hi[2]) < height * 0.05 &&
      Math.abs(span(s, 0) - width) < width * 0.15,
  );
  if (
    plates.length > 2 ||
    plates.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
  )
    return cut;
  const extra = plates.filter((s) => !original.includes(s));
  if (!extra.length) return cut;
  const expected = [...original, ...extra];
  const check = createSectionGeometryCheck(surfaces);
  const start = cut.plane.point[2];
  // Search only the lower half of the remaining distance to the top of the
  // bracket. A wider cut can carry off the crossbar behind it.
  for (const fraction of [1 / 4, 3 / 8, 1 / 2]) {
    const z = start + (bracket.hi[2] - start) * fraction;
    const trial: ISectionCut = {
      ...cut,
      plane: { point: [0, 0, z], normal: cut.plane.normal },
    };
    if (
      selectsExactly(surfaces, mesh, trial, expected) &&
      !check(trial).length &&
      closedCascade(
        surfaces,
        cuts.map((c) => (c === cut ? trial : c)),
        trial,
        geometry.configuration,
      )
    )
      return trial;
  }
  return cut;
}

export function fitTreadSeats(input: Input): Pick<Input, 'seats' | 'cuts'> {
  const { seats, surfaces, geometry, cuts } = input;
  const initial = { seats, cuts };
  if (geometry.rigid || geometry.configuration !== C.QUADVEE) return initial;
  const scene = seatScene(surfaces, geometry, cuts);
  if (!scene) return initial;
  const lower = stripMesh(surfaces, G.Lower);
  const placed = seats.slice();
  const revised = cuts.slice();
  for (const chain of legChainsForConfiguration(geometry.configuration)) {
    if (
      chain.location !== L.FRONT_LEFT_LEG &&
      chain.location !== L.FRONT_RIGHT_LEG
    )
      continue;
    const fit = fitBracket(input, chain, scene, lower);
    if (!fit) return initial;
    placed[seats.findIndex((s) => s.id === fit.placed.id)] = fit.placed;
    const index = cuts.findIndex((c) => c.section === chain.thigh);
    if (index >= 0) revised[index] = axleCut(input, lower, cuts[index], fit);
  }
  return { seats: placed, cuts: revised };
}
