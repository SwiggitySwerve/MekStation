/**
 * Keep the tops of the hips whole when a side torso or an arm is lost.
 *
 * A hip top that is its own torso shell, standing on the waist split with a
 * rim that matches the legs, is handed to the legs. A listed body that does
 * not fit is an error.
 *
 * A piece the torso keeps counts as hip when it lies wholly on one side of
 * centre, starts lower than the highest top taken from that side, and shares
 * some of those tops' front-to-back span. No loss may take any of
 * it. Not covered: hip detail that is part of a shell crossing
 * the centre, that starts above the tops, or that sits wholly in front of or
 * behind them, which is where collar and chin pieces sit.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  groupBounds,
  merge,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { BODY_SIDES, sideOf } from './bodySides';
import { moveShells } from './moveShells';
import { loseSections } from './sectionLoss';
import { stripMesh, type IStripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';

/** Bodies that opt in. Every other body passes through untouched. */
export const HAND_OVER_BODIES: ReadonlySet<string> = new Set([
  'catapult-cplt-k2',
  'catapult-cplt-k3',
  'catapult-cplt-k5',
]);

type Surfaces = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];
/** The vertex numbers of one triangle's corners. */
type Corners = readonly [number, number, number];
type Numbers = (positions: Float32Array) => Int32Array;
type Place = (body: Surfaces) => readonly ISectionCut[];

/** Losses that must stay closed once the hip tops belong to the legs. */
export const HIP_LOSSES: readonly (readonly S[])[] = [
  ...BODY_SIDES.map((side) => [side.arm]),
  ...BODY_SIDES.map((side) => [side.torso]),
  BODY_SIDES.map((side) => side.torso),
  ...BODY_SIDES.map((side) => [side.torso, side.thigh]),
];

function refusal(label: string) {
  return (where: string, reason: string): never => {
    throw Error(`Hip tops refused for ${label} ${where}: ${reason}`);
  };
}

/** Vertex numbers take 17 bits, so a face of three is one exact number. */
const VERTICES = 2 ** 17;

/** One number per distinct position, so faces compare without building text.
 * Positions are equal here exactly when their point keys are. */
function vertexNumbers(): Numbers {
  const byX = new Map<number, Map<number, Map<number, number>>>();
  const read = new WeakMap<Float32Array, Int32Array>();
  let count = 0;
  const number = (x: number, y: number, z: number) => {
    let byY = byX.get(x);
    if (!byY) byX.set(x, (byY = new Map()));
    let byZ = byY.get(y);
    if (!byZ) byY.set(y, (byZ = new Map()));
    let found = byZ.get(z);
    if (found === undefined) {
      if (count === VERTICES)
        throw Error('Hip tops: too many vertices to number');
      byZ.set(z, (found = count++));
    }
    return found;
  };
  return (p) => {
    let numbers = read.get(p);
    if (!numbers) {
      numbers = new Int32Array(p.length / 3);
      for (let i = 0; i < numbers.length; i++)
        numbers[i] = number(p[3 * i], p[3 * i + 1], p[3 * i + 2]);
      read.set(p, numbers);
    }
    return numbers;
  };
}

const corners = (
  of: Int32Array,
  indices: Uint32Array,
  triangle: number,
): Corners => [
  of[indices[3 * triangle]],
  of[indices[3 * triangle + 1]],
  of[indices[3 * triangle + 2]],
];
const faceKey = ([a, b, c]: Corners) => {
  const low = Math.min(a, b, c),
    high = Math.max(a, b, c);
  return (low * VERTICES + (a + b + c - low - high)) * VERTICES + high;
};
const edgeKeys = ([a, b, c]: Corners) =>
  [
    [a, b],
    [b, c],
    [c, a],
  ].map(([p, q]) => Math.min(p, q) * VERTICES + Math.max(p, q));

const faces = (numbers: Numbers, surfaces: Surfaces, group: G): Corners[] =>
  surfaces
    .filter((s) => s.group === group)
    .flatMap(({ positions, indices }) => {
      const of = numbers(positions);
      return Array.from({ length: indices.length / 3 }, (_, t) =>
        corners(of, indices, t),
      );
    });
const faceKeys = (numbers: Numbers, surfaces: Surfaces, group: G) =>
  faces(numbers, surfaces, group).map(faceKey);
const shellFaces = (numbers: Numbers, mesh: IStripMesh, shell: Shell) => {
  const of = numbers(mesh.positions);
  return shell.triangles.map((t) => corners(of, mesh.indices, t));
};

/** Under these cuts: every side has handed a top to the legs, every loss
 * stays closed, no loss cuts a hip piece left on the torso, and each top stays
 * whole with the casting it stands on. Only losing its own leg may take the
 * two. */
export function checkHipTops(
  print: Surfaces,
  body: Surfaces,
  cuts: readonly ISectionCut[],
  label: string,
): void {
  const refuse = refusal(label);
  const numbers = vertexNumbers();

  // The print's torso shells that the legs now carry.
  const upper = stripMesh(print, G.Upper);
  const carried = new Set(faceKeys(numbers, body, G.Lower));
  const tops = upper.shells
    .map((shell) => ({ shell, own: shellFaces(numbers, upper, shell) }))
    .filter(({ own }) => own.every((c) => carried.has(faceKey(c))));
  const sides = BODY_SIDES.map((side) => {
    const taken = tops.filter((t) => sideOf(t.shell) === side.sign);
    // Without one there is no hip height, and nothing would count as hip.
    if (!taken.length)
      refuse(side.name, 'no hip top was handed to the legs on this side');
    return { ...side, taken };
  });

  const torsoMesh = stripMesh(body, G.Upper);
  const pieces = sides.flatMap(({ name, sign, taken }) => {
    const height = Math.max(...taken.map((t) => t.shell.hi[2])),
      back = Math.min(...taken.map((t) => t.shell.lo[1])),
      front = Math.max(...taken.map((t) => t.shell.hi[1]));
    return torsoMesh.shells
      .filter(
        (s) =>
          sideOf(s) === sign &&
          s.lo[2] < height &&
          s.lo[1] <= front &&
          s.hi[1] >= back,
      )
      .map((s) => ({
        name,
        own: shellFaces(numbers, torsoMesh, s).map(faceKey),
      }));
  });

  // The casting a top stands on is every leg face sharing an edge with it.
  const legs = faces(numbers, print, G.Lower).map((c) => ({
    face: faceKey(c),
    edges: edgeKeys(c),
    points: c,
  }));
  const legPoints = new Set(legs.flatMap((leg) => leg.points));
  const standing = tops.map(({ shell, own }) => {
    const rim = new Set(own.flatMap(edgeKeys));
    const side = BODY_SIDES.find((b) => b.sign === sideOf(shell));
    return {
      name: side?.name ?? 'centre',
      goes: (lost: readonly S[]) => lost.some((s) => s === side?.thigh),
      own: own.map(faceKey),
      apart: own.flat().filter((point) => !legPoints.has(point)),
      casting: legs
        .filter((leg) => leg.edges.some((e) => rim.has(e)))
        .map((leg) => leg.face),
    };
  });

  for (const lost of [
    ...BODY_SIDES.map((side) => [side.thigh]),
    ...HIP_LOSSES,
  ]) {
    const { after, selected } = loseSections(body, lost, cuts);
    const open = countOpenSeams(body, after, selected);
    if (open) refuse(lost.join('+'), `${open} open edges`);

    const losing = 'losing ' + lost.join('+');
    const torso = new Set(faceKeys(numbers, after, G.Upper));
    for (const { name, own } of pieces)
      if (own.some((f) => !torso.has(f)))
        refuse(name, losing + ' cuts a hip piece left on the torso');

    const left = faces(numbers, after, G.Lower);
    const kept = new Set(left.map(faceKey)),
      points = new Set(left.flat());
    for (const { name, goes, own, apart, casting } of standing) {
      const both = [...own, ...casting];
      const gone =
        goes(lost) &&
        !both.some((f) => kept.has(f)) &&
        !apart.some((point) => points.has(point));
      if (!gone && !both.every((f) => kept.has(f)))
        refuse(name, losing + ' cuts a hip top or parts it from its casting');
    }
  }
}

/** Move to the legs every hip top that an arm or torso loss would cut. */
function moveHipTops(
  surfaces: Surfaces,
  cuts: readonly ISectionCut[],
  label: string,
): Surfaces {
  const refuse = refusal(label);
  const numbers = vertexNumbers();
  const waist = groupBounds(surfaces, G.Lower).hi[2];
  const survivors = BODY_SIDES.flatMap((s) => [s.arm, s.torso]).map(
    (section) =>
      new Set(
        faceKeys(
          numbers,
          loseSections(surfaces, [section], cuts).after,
          G.Upper,
        ),
      ),
  );
  const print = stripMesh(surfaces, G.Upper);
  const onWaist = (shell: Shell) =>
    shell.lo[2] === waist &&
    shellFaces(numbers, print, shell).some((c) =>
      survivors.some((set) => !set.has(faceKey(c))),
    );
  if (print.shells.some((s) => !sideOf(s) && onWaist(s)))
    refuse('centre', 'a centre casting on the waist would be cut');

  // Pieces go together: one can rest on another.
  const move = (ids: readonly number[], where: string) =>
    (
      moveShells(surfaces, G.Upper, ids, 'leg-rim') ??
      moveShells(surfaces, G.Upper, ids, 'leg-rim-pinched')
    )?.surfaces ??
    refuse(where, 'the hip top rim does not match the legs edge for edge');
  const tops = BODY_SIDES.flatMap(({ name, sign }) => {
    const ids = print.shells
      .filter((s) => sideOf(s) === sign && onWaist(s))
      .map((s) => s.id);
    if (!ids.length)
      refuse(name, 'no hip top standing on the waist is cut on this side');
    // Try each side alone, so a refusal names the side that fails.
    move(ids, name);
    return ids;
  });
  // Both sides move in one step: the waist is read from the legs, and it
  // would rise once one side's tops had joined them.
  return merge(move(tops, 'both'));
}

/** Hand the hip tops to the legs, let `place` set the cuts on the result, and
 * hold those cuts, the ones that ship, to the hip rules. `planned` cuts only
 * decide which tops an arm or torso loss would cut. */
export function handOver(
  surfaces: Surfaces,
  planned: readonly ISectionCut[],
  label: string,
  place: Place = () => planned,
): { readonly body: Surfaces; readonly cuts: readonly ISectionCut[] } {
  const body = moveHipTops(surfaces, planned, label);
  const cuts = place(body);
  checkHipTops(surfaces, body, cuts, label);
  return { body, cuts };
}

/** Before a body's damage table is built. A body off the list only has its
 * cuts placed. */
export function handOverHipTops(
  modelId: string,
  level: MountLevel,
  surfaces: Surfaces,
  planned: readonly ISectionCut[],
  place: Place,
): { readonly body: Surfaces; readonly cuts: readonly ISectionCut[] } {
  if (!HAND_OVER_BODIES.has(modelId))
    return { body: surfaces, cuts: place(surfaces) };
  return handOver(surfaces, planned, `${modelId} ${level}`, place);
}
