/**
 * Move a seat where two full size guns touch or a muzzle is blocked, by the
 * shortest step the gallery's check accepts. Nothing else moves a seat.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';

import type { ISeatPoint } from '../mounts/points';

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

interface IShift {
  readonly seat: ISeatHardpoint;
  readonly x: number;
  readonly along: number;
  readonly z: number;
}

/** A seat moved in its own picture, at both levels; nothing when it cannot. */
function shifted(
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
      const { foot } = spots.at(
        level,
        aim,
        shape,
        x + dx,
        z + dz,
        seat.location,
      );
      if (typeof foot === 'string') return;
      next = foot.depth;
    }
    // A seat on a printed barrel never had its whole rear end in armor;
    // for it the live check alone says whether the gun floats.
    const inArmor = (px: number, pd: number, pz: number) =>
      spots.held(level, face, seat.group, shape, px, pd, pz);
    if (inArmor(x, depth, z) && !inArmor(x + dx, next, z + dz)) return;
    origins[level] = face.world(x + dx, next, z + dz);
  }
  return {
    ...seatPoint(seat, aim, origins),
    existing: true,
    moved: { from: origin, why: '' },
  };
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
  const movable = own.filter(
    (s) =>
      !s.extraPoint &&
      !s.podFace &&
      !s.moved &&
      !points.some((p) => p.id === s.id),
  );
  if (!movable.length)
    return cannot(
      'its seats are printed bays, extra points or seats already moved, which are not moved',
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
            affected.flatMap((g) =>
              judge
                .arrange(state.tables(), g)
                .placed.filter((p) => p.seatId === seat.id)
                .map((p) => p.gun.style),
            ),
          ),
        ],
        sizing,
      ),
    ]),
  );
  let tried = 0;
  for (const move of shifts(state, movable)) {
    if (state.late()) break;
    // First with the seat snapped to the armor, then at its old depth.
    for (const keepDepth of [false, true]) {
      const moved = move.map((shift) =>
        shifted(state, shift, shapes.get(shift.seat.id)!, keepDepth),
      );
      if (moved.some((p) => !p)) continue;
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
  if (best) return state.accept(best.next, best.trial, best.judged);
  cannot(
    `no move of up to ${SHIFTS[SHIFTS.length - 1]} body units parted them, ${tried} tried with the live check`,
  );
}

export function separateTouching(state: ISearchState): void {
  for (const ids of conflicts(state).values()) separate(state, ids);
}
