/**
 * Move a seat where two full size guns touch or a muzzle is blocked, by the
 * shortest step the gallery's checks accept and which leaves the gun as well
 * supported as before. A group of three or more seats which touch is also
 * moved apart evenly about its middle. Nothing else moves a seat.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';

import type { ISeatPoint } from '../mounts/points';

import { noLessSupported, type IBearing } from './face';
import { gunShape, type IGunShape } from './gunShape';
import {
  noWorse,
  type ILoadoutGroup,
  type IOutcome,
  type Tables,
} from './judge';
import { seatPoint, type ISearchState } from './state';

/** How far a seat is moved, in body units. */
const SHIFTS = [0.4, 0.8, 1.2, 1.7, 2.3, 3, 3.8, 4.7];
/** How many times as far apart the seats of a group are put. */
const SPREADS = [1.2, 1.35, 1.5, 1.7, 2, 2.3];

interface IShift {
  readonly seat: ISeatHardpoint;
  readonly x: number;
  readonly along: number;
  readonly z: number;
}

/** What a seat rested on before any move, by seat, level and gun shape. */
const restedOn = new WeakMap<IGunShape, Map<string, IBearing>>();

/** A seat moved in its own picture, at both levels; nothing when it cannot. */
export function shifted(
  { spots }: ISearchState,
  { seat, x: dx, along, z: dz }: IShift,
  shape: IGunShape,
  keepDepth: boolean,
): ISeatPoint | undefined {
  const { forward, up, origin } = seat.anchor.rest;
  const aim = { forward, up, angle: 0 };
  const origins = {} as Record<MountLevel, FrameVec3>;
  for (const level of LEVELS) {
    const face = spots.face(level, aim);
    if (!face) return;
    const own = seat.anchor.origins?.[level] ?? origin;
    const [x, depth, z] = face.local(own);
    let next = depth + along;
    if ((dx || dz) && !keepDepth) {
      const there = spots.settle(
        level,
        aim,
        shape,
        x + dx,
        z + dz,
        seat.location,
      );
      if (typeof there === 'string') return;
      next = there.held ?? there.foot.depth;
    }
    // A seat on a printed barrel never had its whole rear end in armor, so
    // a move is measured against what the seat rested on before.
    const rests = (px: number, pd: number, pz: number) =>
      spots.bearing(level, face, seat, shape, px, pd, pz);
    let known = restedOn.get(shape);
    if (!known) restedOn.set(shape, (known = new Map()));
    let before = known.get(seat.id + level);
    if (!before) known.set(seat.id + level, (before = rests(x, depth, z)));
    if (!noLessSupported(before, rests(x + dx, next, z + dz))) return;
    origins[level] = face.world(x + dx, next, z + dz);
  }
  return {
    ...seatPoint(seat, aim, origins),
    existing: true,
    moved: { from: origin, why: '' },
  };
}

/** Each place of a group moved out from its middle by one factor. */
export function spreadOf(
  places: readonly (readonly [number, number])[],
  factor: number,
): [number, number][] {
  const middle = [0, 1].map(
    (axis) => places.reduce((sum, p) => sum + p[axis], 0) / places.length,
  );
  return places.map(([x, z]) => [
    (factor - 1) * (x - middle[0]),
    (factor - 1) * (z - middle[1]),
  ]);
}

/** Moves which take a whole group apart, least first. */
function* spreads(
  { spots }: ISearchState,
  of: readonly ISeatHardpoint[],
): Generator<IShift[]> {
  const { forward, up } = of[0].anchor.rest;
  const face = spots.face(MountLevel.Studio, { forward, up, angle: 0 });
  if (!face) return;
  const places = of.map((seat) => {
    const [x, , z] = face.local(seat.anchor.rest.origin);
    return [x, z] as const;
  });
  for (const factor of SPREADS)
    yield spreadOf(places, factor).map(([x, z], i) => ({
      seat: of[i],
      x,
      along: 0,
      z,
    }));
}

/** Moves which part two seats, or take one out of the way, shortest first. */
function* shifts(
  { spots }: ISearchState,
  of: readonly ISeatHardpoint[],
): Generator<IShift[]> {
  const [a, b] = of;
  let apart: [number, number] | undefined;
  if (b) {
    const face = spots.face(MountLevel.Studio, {
      forward: a.anchor.rest.forward,
      up: a.anchor.rest.up,
      angle: 0,
    });
    if (face) {
      const [ax, , az] = face.local(a.anchor.rest.origin);
      const [bx, , bz] = face.local(b.anchor.rest.origin);
      const length = Math.hypot(bx - ax, bz - az);
      if (length > 0.01) apart = [(bx - ax) / length, (bz - az) / length];
    }
  }
  const ways: readonly (readonly [number, number, number])[] = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 0, 1],
    [0, 0, -1],
    [0, 1, 0],
  ];
  for (const d of SHIFTS) {
    if (apart) {
      const [ux, uz] = apart;
      const half = d / 2;
      // Both apart keeps the pair centered where it was.
      yield [
        { seat: a, x: -ux * half, along: 0, z: -uz * half },
        { seat: b, x: ux * half, along: 0, z: uz * half },
      ];
      yield [{ seat: a, x: -ux * d, along: 0, z: -uz * d }];
      yield [{ seat: b, x: ux * d, along: 0, z: uz * d }];
    }
    for (const [x, along, z] of ways)
      for (const seat of of)
        yield [{ seat, x: x * d, along: along * d, z: z * d }];
  }
}

const PART = /^(.*?)\[(\d+)\]$/;

/** The sets of seats whose guns touch or whose muzzle is blocked. */
function conflicts(state: ISearchState): Map<string, string[]> {
  const { groups, stuck } = state;
  const found = new Map<string, string[]>();
  for (const group of groups)
    for (const level of LEVELS)
      for (const issue of state.outcome(group).issues[level]) {
        const [, kind, rest] = /^(collision|blocked):(.+)$/.exec(issue) ?? [];
        if (!kind) continue;
        const parts = rest.split('/').map((part) => PART.exec(part)?.[1]);
        if (parts.some((id) => !id)) {
          for (const part of rest.split('/'))
            stuck.set(
              part.replace(/\[.*$/, ''),
              'a gun meets a cover plate or a printed part of the body, for which no move is made',
            );
          continue;
        }
        const ids = [...new Set(parts as string[])].sort();
        found.set(ids.join('/'), ids);
      }
  return found;
}

function separate(state: ISearchState, ids: readonly string[]): void {
  const { seats, stuck, points, judge, sizing } = state;
  const own = ids.map((id) => seats.find((s) => s.id === id)!);
  const cannot = (why: string) => ids.forEach((id) => stuck.set(id, why));
  // Committed and kept limits were measured with their partner where it is.
  const named = new Set(
    seats.flatMap((s) => s.crowded?.flatMap((l) => l.with ?? []) ?? []),
  );
  const movable = own.filter(
    (s) =>
      !s.extraPoint &&
      !s.podFace &&
      !s.moved &&
      !state.keptSeats.has(s.id) &&
      !named.has(s.id) &&
      !points.some((p) => p.id === s.id),
  );
  // A group is only moved apart evenly when every seat of it may move.
  const group = ids.length > 2;
  if (group && movable.length < ids.length) return;
  if (!movable.length)
    return cannot(
      'its seats are printed bays, extra points, seats already moved, seats a person kept or seats a limit names, which are not moved',
    );
  const affected = state.having(new Set(own.map((s) => s.location)));
  // A variant is helped only when its guns part at both detail levels.
  const touching = (result: IOutcome) =>
    LEVELS.some((level) =>
      result.issues[level].some((issue) =>
        ids.some((id) => issue.includes(id + '[')),
      ),
    );
  const before = affected.filter((g) => touching(state.outcome(g))).length;
  if (!before) return;
  let best:
    | {
        left: number;
        next: readonly ISeatPoint[];
        trial: Tables;
        judged: Map<ILoadoutGroup, IOutcome>;
      }
    | undefined;
  const shapes = new Map(
    state.standing(affected).map(({ seat }) => [
      seat.id,
      gunShape(
        [
          ...new Set(
            affected.flatMap((g) => {
              const { placed, leaving } = judge.arrange(state.tables(), g);
              return [...placed, ...leaving]
                .filter((p) => p.seatId === seat.id)
                .map((p) => p.gun.style);
            }),
          ),
        ],
        sizing,
      ),
    ]),
  );
  let tried = 0,
    unsupported = 0,
    costly = 0,
    ended = false;
  for (const move of (group ? spreads : shifts)(state, movable)) {
    ended = state.late();
    if (ended) break;
    // First with the seat snapped to the armor, then at its old depth.
    for (const keepDepth of [false, true]) {
      const moved = move.map((shift) =>
        shifted(state, shift, shapes.get(shift.seat.id)!, keepDepth),
      );
      if (moved.some((p) => !p)) {
        unsupported++;
        continue;
      }
      const why =
        ids.length > 1
          ? 'two full size guns touch here'
          : 'the muzzle was blocked';
      const next = [
        ...points,
        ...(moved as ISeatPoint[]).map((p) => ({
          ...p,
          moved: { from: p.moved!.from, why },
        })),
      ];
      const trial = judge.tables(next);
      if (typeof trial === 'string') continue;
      if (!judge.sound(trial)) {
        costly++;
        continue;
      }
      tried++;
      const judged = state.judged();
      let left = 0;
      const fine = affected.every((group) => {
        const result = judge.judge(trial, group);
        judged.set(group, result);
        if (touching(result)) left++;
        return noWorse(state.outcome(group), result);
      });
      if (!fine || left >= (best?.left ?? before)) continue;
      best = { left, next, trial, judged };
      if (!left) break;
    }
    if (best && !best.left) break;
  }
  const counted =
    `${tried} tried with the live check, ${unsupported} refused because ` +
    `the gun would be less supported, ${costly} because the gallery record ` +
    'would lose a seat check';
  if (best) {
    state.accept(best.next, best.trial, best.judged);
    // The pairs of a group have said why their guns touch.
    if (best.left && !group)
      cannot(
        ended
          ? `the time limit ended the search after a move which parted them in some variants only, ${counted}`
          : `a move parted them in some variants only, ${counted}`,
      );
    return;
  }
  if (group) return;
  cannot(
    ended
      ? `not found: the time limit ended the search, ${counted}`
      : `no move of up to ${SHIFTS[SHIFTS.length - 1]} body units parted them, ${counted}`,
  );
}

/** The seats which touch each other, directly or through a third. */
export function clusters(pairs: Iterable<readonly string[]>): string[][] {
  let found: Set<string>[] = [];
  for (const ids of pairs) {
    const joined = found.filter((set) => ids.some((id) => set.has(id)));
    found = found.filter((set) => !joined.includes(set));
    found.push(new Set([...joined.flatMap((set) => [...set]), ...ids]));
  }
  return found.map((set) => [...set].sort()).filter((ids) => ids.length > 2);
}

export function separateTouching(state: ISearchState): void {
  for (const ids of conflicts(state).values()) separate(state, ids);
  for (const ids of clusters(conflicts(state).values())) separate(state, ids);
}
