/**
 * Keep the tops of the hips whole when a side torso or an arm is lost.
 *
 * A hip top that is its own torso shell, standing on the waist split with a
 * rim that matches the legs, is handed to the legs. A listed body that does
 * not fit is an error.
 *
 * A piece the torso keeps counts as hip when it lies wholly on one side of
 * centre, starts lower than the highest top taken from that side, and shares
 * some of those tops' front-to-back span. Losing that arm or side torso may
 * take none of it. Not covered: hip detail that is part of a shell crossing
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
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { moveShells } from './moveShells';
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

const SIDES = [
  {
    name: 'left',
    sign: -1,
    arm: S.LEFT_UPPER_ARM,
    torso: S.LEFT_TORSO,
    thigh: S.LEFT_THIGH,
  },
  {
    name: 'right',
    sign: 1,
    arm: S.RIGHT_UPPER_ARM,
    torso: S.RIGHT_TORSO,
    thigh: S.RIGHT_THIGH,
  },
] as const;

/** Losses that must stay closed once the hip tops belong to the legs. */
const CHECKED_LOSSES = [
  [S.LEFT_UPPER_ARM],
  [S.RIGHT_UPPER_ARM],
  [S.LEFT_TORSO],
  [S.RIGHT_TORSO],
  [S.LEFT_TORSO, S.RIGHT_TORSO],
  [S.LEFT_TORSO, S.LEFT_THIGH],
  [S.RIGHT_TORSO, S.RIGHT_THIGH],
];

function refusal(label: string) {
  return (where: string, reason: string): never => {
    throw Error(`Hip tops refused for ${label} ${where}: ${reason}`);
  };
}

function damage(
  surfaces: Surfaces,
  lost: readonly S[],
  cuts: readonly ISectionCut[],
) {
  const omitted = lost.flatMap((s) => sectionSubtree(s));
  const selected = cuts.filter((c) => omitted.includes(c.section));
  return {
    selected,
    after: segmentBodySurfaces(surfaces, omitted, selected).surfaces,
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

/** Whether a shell lies wholly on one side of centre, touching it nowhere. */
export const onSide = (sign: number, shell: Shell): boolean =>
  sign * shell.lo[0] > 0 && sign * shell.hi[0] > 0;
/** Whether a shell reaches or crosses the centre, as the pelvis does. */
export const straddlesCentre = (shell: Shell): boolean =>
  !onSide(-1, shell) && !onSide(1, shell);

/** Under these cuts: every side has handed a top to the legs, every loss
 * stays closed, no arm or torso loss takes a piece of hip, and each top stays
 * or goes whole, with the casting it stands on. */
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
  const sides = SIDES.map((side) => {
    const taken = tops.filter((t) => onSide(side.sign, t.shell));
    // Without one there is no hip height, and nothing would count as hip.
    if (!taken.length)
      refuse(side.name, 'no hip top was handed to the legs on this side');
    return { ...side, taken };
  });

  // One damaged body per loss, however often it is asked for.
  const done = new Map<string, ReturnType<typeof damage>>();
  const lose = (lost: readonly S[]) => {
    const key = lost.join('+');
    const found = done.get(key) ?? damage(body, lost, cuts);
    done.set(key, found);
    return found;
  };
  for (const lost of CHECKED_LOSSES) {
    const { after, selected } = lose(lost);
    const open = countOpenSeams(body, after, selected);
    if (open) refuse(lost.join('+'), `${open} open edges`);
  }

  const torsoMesh = stripMesh(body, G.Upper);
  for (const { name, sign, arm, torso, taken } of sides) {
    const height = Math.max(...taken.map((t) => t.shell.hi[2])),
      back = Math.min(...taken.map((t) => t.shell.lo[1])),
      front = Math.max(...taken.map((t) => t.shell.hi[1]));
    const pieces = torsoMesh.shells.filter(
      (s) =>
        onSide(sign, s) &&
        s.lo[2] < height &&
        s.lo[1] <= front &&
        s.hi[1] >= back,
    );
    for (const section of [arm, torso]) {
      const left = new Set(faceKeys(numbers, lose([section]).after, G.Upper));
      if (
        pieces.some((s) =>
          shellFaces(numbers, torsoMesh, s).some((c) => !left.has(faceKey(c))),
        )
      )
        refuse(name, `losing ${section} cuts a hip piece left on the torso`);
    }
  }

  // The casting a top stands on is every leg face sharing an edge with it.
  const legs = faces(numbers, print, G.Lower).map((c) => ({
    face: faceKey(c),
    edges: edgeKeys(c),
    points: c,
  }));
  const legPoints = new Set(legs.flatMap((leg) => leg.points));
  const standing = tops.map(({ own }) => {
    const rim = new Set(own.flatMap(edgeKeys));
    return {
      own: own.map(faceKey),
      apart: own.flat().filter((point) => !legPoints.has(point)),
      casting: legs
        .filter((leg) => leg.edges.some((e) => rim.has(e)))
        .map((leg) => leg.face),
    };
  });
  for (const { name, thigh } of SIDES) {
    const after = faces(numbers, lose([thigh]).after, G.Lower);
    const kept = new Set(after.map(faceKey)),
      points = new Set(after.flat());
    for (const { own, apart, casting } of standing) {
      const whole = [...own, ...casting].every((f) => kept.has(f));
      const gone =
        ![...own, ...casting].some((f) => kept.has(f)) &&
        !apart.some((point) => points.has(point));
      if (!whole && !gone)
        refuse(
          name,
          `losing ${thigh} slices a hip top or parts it from its casting`,
        );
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
  const survivors = SIDES.flatMap((s) => [s.arm, s.torso]).map(
    (section) =>
      new Set(
        faceKeys(numbers, damage(surfaces, [section], cuts).after, G.Upper),
      ),
  );
  const print = stripMesh(surfaces, G.Upper);
  const onWaist = (shell: Shell) =>
    shell.lo[2] === waist &&
    shellFaces(numbers, print, shell).some((c) =>
      survivors.some((set) => !set.has(faceKey(c))),
    );
  if (print.shells.some((s) => straddlesCentre(s) && onWaist(s)))
    refuse('centre', 'a centre casting on the waist would be cut');

  // Pieces go together: one can rest on another.
  const move = (ids: readonly number[], where: string) =>
    (
      moveShells(surfaces, G.Upper, ids, 'leg-rim') ??
      moveShells(surfaces, G.Upper, ids, 'leg-rim-pinched')
    )?.surfaces ??
    refuse(where, 'the hip top rim does not match the legs edge for edge');
  const tops = SIDES.flatMap(({ name, sign }) => {
    const ids = print.shells
      .filter((s) => onSide(sign, s) && onWaist(s))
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
