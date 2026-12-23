/**
 * Keep the tops of the hips on the legs and whole, through damage and torso
 * twists.
 *
 * A hip top is a torso shell of its own that starts on the waist split and
 * lies wholly on one side of centre. Each one is handed to the legs, whether
 * or not a loss would cut it, and its rim must match the legs edge for edge.
 * A shell on the waist that straddles the centre is a pelvis casting and
 * stays; one that reaches more than twice as far to one side as to the other
 * could be either, and is refused. A body handed over that does not fit is an
 * error.
 *
 * A piece the torso keeps counts as hip when it lies wholly on one side of
 * centre, has its middle height below the highest top taken from that side,
 * and shares some of those tops' front-to-back span. No loss may take any of
 * it. Not covered: hip detail that is part of a shell crossing the centre,
 * that stands mostly above the tops (as the H2's rear plates do, which go with
 * their torso), or that sits wholly in front of or behind them, which is where
 * collar and chin pieces sit. Nor is a twist: a piece that starts just above
 * the waist split stays on the torso and turns with it.
 *
 * A hip top can stand on a casting that is one piece with the pelvis and both
 * legs, and then a lost leg has to be cut off it. No general rule here can
 * tell a good cut from a bad one, so such a loss is refused unless the caller
 * gives the digest of what each leg loss leaves of the legs, which changes
 * with the body and with its leg cuts. Every leg loss must then leave exactly
 * that. Give a digest only after looking at the loss and testing it on the
 * body itself.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import {
  groupBounds,
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { BODY_SIDES, sideOf } from './bodySides';
import { newlyLoose } from './loosePieces';
import { moveShells } from './moveShells';
import { loseSections } from './sectionLoss';
import { stripMesh, type IStripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';

/** Bodies that `handOverHipTops` hands over while it places their cuts. The
 * Dervish is not listed: its armour must first be cut free, after its cuts are
 * final, so `dervishHipArmour` calls `handOver` itself. */
export const HAND_OVER_BODIES: ReadonlySet<string> = new Set([
  'catapult-cplt-h2',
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

/** The digest of what is left of the legs after losing the left one, the right
 * one or both. */
export type MeasuredLegs = Readonly<Record<'left' | 'right' | 'both', string>>;

/** Losses that must stay closed once the hip tops belong to the legs. */
export const HIP_LOSSES: readonly (readonly S[])[] = [
  ...BODY_SIDES.map((side) => [side.arm]),
  ...BODY_SIDES.map((side) => [side.torso]),
  BODY_SIDES.map((side) => side.torso),
  ...BODY_SIDES.map((side) => [side.torso, side.thigh]),
];

function refused(who: string, reason: string): never {
  throw Error(`Hip tops refused for ${who}: ${reason}`);
}

const refusal =
  (label: string) =>
  (where: string, reason: string): never =>
    refused(`${label} ${where}`, reason);

/** Vertex numbers take 17 bits, so a face of three is one exact number. */
const VERTICES = 2 ** 17;

/** One number per distinct position, so faces compare without building text.
 * Positions are equal here exactly when their point keys are. */
function vertexNumbers(label: string): Numbers {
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
      if (count === VERTICES) refused(label, 'too many vertices to number');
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

/** The shells of a torso mesh that start on the print's waist split, where
 * the hip tops and the pelvis plates stand. */
export function onWaist(print: Surfaces, torso: IStripMesh): Shell[] {
  const waist = groupBounds(print, G.Lower).hi[2];
  return torso.shells.filter((s) => s.lo[2] === waist);
}

/** Under these cuts: every side has handed its tops to the legs, and after
 * every loss the cuts are closed, nothing new hangs loose, and each hip part
 * is whole. A hip part is a leg shell that carries a top, with its complete
 * casting, or a hip piece left on the torso. Only losing its own leg may take
 * a leg shell, and only by removing whole shells, so nothing of it can stay,
 * unless every leg loss leaves exactly the `measured` legs.
 * Which other castings go with a lost leg is for `keepHipDrums` to check, when
 * it places the cuts. */
export function checkHipTops(
  print: Surfaces,
  body: Surfaces,
  cuts: readonly ISectionCut[],
  label: string,
  measured?: MeasuredLegs,
): void {
  const refuse = refusal(label);
  const numbers = vertexNumbers(label);

  // The print's torso shells that the legs now carry.
  const upper = stripMesh(print, G.Upper);
  const carried = new Set(faceKeys(numbers, body, G.Lower));
  const tops = upper.shells
    .map((shell) => ({ shell, own: shellFaces(numbers, upper, shell) }))
    .filter(({ own }) => own.every((c) => carried.has(faceKey(c))));
  const torsoMesh = stripMesh(body, G.Upper);
  const sides = BODY_SIDES.map((side) => {
    const taken = tops.filter((t) => sideOf(t.shell) === side.sign);
    // Without one there is no hip height, and nothing would count as hip.
    if (!taken.length)
      refuse(side.name, 'no hip top was handed to the legs on this side');
    if (onWaist(print, torsoMesh).some((s) => sideOf(s) === side.sign))
      refuse(side.name, 'a hip top is left on the torso');
    return { ...side, taken };
  });

  const topFaces = new Set(tops.flatMap(({ own }) => own.map(faceKey)));
  const legMesh = stripMesh(body, G.Lower);
  const part = (mesh: IStripMesh, shell: Shell, what: string) => ({
    what,
    side: BODY_SIDES.find((side) => side.sign === sideOf(shell)),
    group: mesh.group,
    own: shellFaces(numbers, mesh, shell).map(faceKey),
  });
  const parts = [
    ...legMesh.shells
      .filter((s) =>
        shellFaces(numbers, legMesh, s).some((c) => topFaces.has(faceKey(c))),
      )
      .map((s) => part(legMesh, s, 'a hip top or its casting')),
    ...sides.flatMap(({ sign, taken }) => {
      const height = Math.max(...taken.map((t) => t.shell.hi[2])),
        back = Math.min(...taken.map((t) => t.shell.lo[1])),
        front = Math.max(...taken.map((t) => t.shell.hi[1]));
      return torsoMesh.shells
        .filter(
          (s) =>
            sideOf(s) === sign &&
            s.lo[2] + s.hi[2] < 2 * height &&
            s.lo[1] <= front &&
            s.hi[1] >= back,
        )
        .map((s) => part(torsoMesh, s, 'a hip piece left on the torso'));
    }),
  ];

  const removals = cuts.filter((c) => c.mode === Mode.REMOVE_SHELLS);
  const looseAfter = newlyLoose(body);
  for (const lost of [
    ...BODY_SIDES.map((side) => [side.thigh]),
    BODY_SIDES.map((side) => side.thigh),
    ...HIP_LOSSES,
  ]) {
    const where = lost.join('+');
    const { after, selected } = loseSections(body, lost, cuts);
    // Clips can leave a slice with none of its old faces, so a leg shell only
    // counts as gone when the removal of whole shells takes it.
    const unremoved = removals.length
      ? new Set(
          faceKeys(numbers, loseSections(body, lost, removals).after, G.Lower),
        )
      : carried;
    const damaged = new Map(
      [G.Upper, G.Lower].map((g) => [g, new Set(faceKeys(numbers, after, g))]),
    );
    const [leg, other] = BODY_SIDES.filter((s) => lost.includes(s.thigh));
    const expected = leg && measured?.[other ? 'both' : leg.name];
    if (expected !== undefined) {
      const legs = surfaceDigest(after.filter((s) => s.group === G.Lower));
      if (legs !== expected)
        refuse(where, `not the measured legs, but ${legs}`);
    }
    for (const { what, side, group, own } of parts) {
      const whole = own.every((f) => damaged.get(group)!.has(f));
      const gone =
        group === G.Lower &&
        (expected !== undefined ||
          (lost.some((s) => s === side?.thigh) &&
            !own.some((f) => unremoved.has(f))));
      if (!whole && !gone)
        refuse(side?.name ?? 'centre', `losing ${where} cuts ${what}`);
    }
    const open = countOpenSeams(body, after, selected);
    if (open) refuse(where, `${open} open edges`);
    const loose = looseAfter(after).length;
    if (loose) refuse(where, `${loose} pieces hang loose`);
  }
}

/** Move every hip top to the legs. The `planned` cuts only show whether an
 * arm or torso loss would take a pelvis casting. */
function moveHipTops(
  surfaces: Surfaces,
  planned: readonly ISectionCut[],
  label: string,
): Surfaces {
  const refuse = refusal(label);
  const numbers = vertexNumbers(label);
  const survivors = BODY_SIDES.flatMap((s) => [s.arm, s.torso]).map(
    (section) =>
      new Set(
        faceKeys(
          numbers,
          loseSections(surfaces, [section], planned).after,
          G.Upper,
        ),
      ),
  );
  const print = stripMesh(surfaces, G.Upper);
  const standing = onWaist(surfaces, print);
  const across = standing.filter((s) => !sideOf(s));
  const cut = (shell: Shell) =>
    shellFaces(numbers, print, shell).some((c) =>
      survivors.some((set) => !set.has(faceKey(c))),
    );
  if (across.some(cut))
    refuse('centre', 'a centre casting on the waist would be cut');
  const lopsided = (s: Shell) =>
    Math.max(-s.lo[0], s.hi[0]) > 2 * Math.min(-s.lo[0], s.hi[0]);
  if (across.some(lopsided))
    refuse('centre', 'cannot tell a pelvis casting from a hip top');

  // Pieces go together: one can rest on another.
  const move = (ids: readonly number[], where: string) =>
    (
      moveShells(surfaces, G.Upper, ids, 'leg-rim') ??
      moveShells(surfaces, G.Upper, ids, 'leg-rim-pinched')
    )?.surfaces ??
    refuse(where, 'the hip top rim does not match the legs edge for edge');
  const tops = BODY_SIDES.flatMap(({ name, sign }) => {
    const ids = standing.filter((s) => sideOf(s) === sign).map((s) => s.id);
    if (!ids.length) refuse(name, 'no hip top stands on the waist here');
    // Try each side alone, so a refusal names the side that fails.
    move(ids, name);
    return ids;
  });
  // Both sides move in one step: the waist is read from the legs, and it
  // would rise once one side's tops had joined them.
  return merge(move(tops, 'both'));
}

/** Hand the hip tops to the legs, let `place` set the cuts on the result, and
 * hold those cuts, the ones that ship, to the hip rules. */
export function handOver(
  surfaces: Surfaces,
  planned: readonly ISectionCut[],
  label: string,
  place: Place,
  measured?: MeasuredLegs,
): { readonly body: Surfaces; readonly cuts: readonly ISectionCut[] } {
  const body = moveHipTops(surfaces, planned, label);
  const cuts = place(body);
  checkHipTops(surfaces, body, cuts, label, measured);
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
