/**
 * What the search does about guns which touch or are blocked, in this order:
 * move seats apart, give the guns without a seat their extra points, carry the
 * muzzle of a flush lens a little further out, and measure where seats are
 * crowded, so that further extra points take a gun which leaves such a seat.
 * A gun without a seat comes first: it is not drawn at all, and the time of a
 * run is limited. The lens step runs even when that time is spent: it is short
 * and ends by itself.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { ICrowding } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isShallow } from '@/components/gameplay/miniatureAssets/weaponSize';
import { HardpointAnchorKind } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IMech } from './mech';
import type { ISearchState } from './state';

import { collarMatches } from '../gallery/registration';
import { assembleCustomMount } from '../meshMemory';
import {
  isLensMuzzle,
  readPointsFile,
  type IPointLimit,
  type ISeatPoint,
} from '../mounts/points';
import { measureLimits } from './crowding';
import { newIssues, type IOutcome, type Tables } from './judge';
import { separateTouching } from './moves';

/** How much further the muzzle of a lens is tried, in body units. */
const LENS_STEPS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.2];
/** A longer step is reported for a person to look at. */
const LONG_STEP = 0.6;

const note = (mech: IMech, text: string) =>
  process.stdout.write(`gun points ${mech.printId}: ${text}\n`);

/** The entry of a seat which keeps its place, to state more about it. */
function entryOf(state: ISearchState, id: string): ISeatPoint {
  const known = state.points.find((p) => p.id === id);
  if (known) return known;
  const { section, location, facing, group, anchor } = state.seats.find(
    (s) => s.id === id,
  )!;
  return {
    id,
    section,
    location,
    facing,
    group,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: anchor.rest,
    },
    existing: true,
  };
}

const withEntries = (
  points: readonly ISeatPoint[],
  entries: readonly ISeatPoint[],
): ISeatPoint[] => [
  ...points.filter((p) => !entries.some((e) => e.id === p.id)),
  ...entries,
];

const issuesOf = (result: IOutcome) =>
  LEVELS.flatMap((level) => result.issues[level].map((i) => level + ' ' + i));

/** Put entries on trial: they are kept when they add no issue. A gun counted
 * as waiting for a point is not a lost gun. */
function trialOf(state: ISearchState, entries: readonly ISeatPoint[]) {
  const next = withEntries(state.points, entries);
  const tables = state.judge.tables(next);
  if (typeof tables === 'string' || !state.judge.sound(tables)) return;
  const locations = new Set<string>(entries.map((e) => e.location));
  const judged = state.judged();
  for (const group of state.having(locations)) {
    const after = state.judge.judge(tables, group);
    if (newIssues(state.outcome(group), after).length) return;
    judged.set(group, after);
  }
  return { next, tables, judged };
}

/** How many loadouts have this issue at a seat. */
const blockedOn = (
  state: ISearchState,
  id: string,
  judged: ReadonlyMap<unknown, IOutcome>,
) =>
  [...judged.values()].filter((result) =>
    issuesOf(result).some((i) => i.includes(` blocked:${id}[`)),
  ).length;

/** A gun on a flush lens keeps the artist's short length, and its rim sits
 * under the lip of the armor. The smallest step further out which clears it. */
function liftLenses(state: ISearchState, mech: IMech): void {
  const committed = customMountSeats(mech.tables.studio);
  for (const seat of committed) {
    const fit = seat.barrelFit;
    if (seat.extraPoint || state.keptSeats.has(seat.id)) continue;
    if (!fit || !isShallow(fit)) continue;
    const affected = state.having(new Set([seat.location]));
    for (const group of affected) state.outcome(group);
    const before = blockedOn(state, seat.id, state.judged());
    if (!before) continue;
    const base = Math.max(
      ...LEVELS.map((level) => {
        const own = customMountSeats(mech.tables[level]).find(
          (s) => s.id === seat.id,
        );
        return (
          own?.muzzle ??
          (own?.barrelFit?.front ?? 0) * (own?.anchor.rest.scale ?? 1)
        );
      }),
    );
    let best:
      | { left: number; step: number; trial: ReturnType<typeof trialOf> }
      | undefined;
    for (const step of LENS_STEPS) {
      const muzzle = Math.round((base + step) * 1000) / 1000;
      if (!isLensMuzzle(seat, muzzle)) break;
      const trial = trialOf(state, [{ ...entryOf(state, seat.id), muzzle }]);
      if (!trial) continue;
      const left = blockedOn(state, seat.id, trial.judged);
      if (left >= (best?.left ?? before)) continue;
      best = { left, step, trial };
      if (!left || state.late()) break;
    }
    if (!best?.trial) continue;
    const { next, tables, judged } = best.trial;
    state.accept(next, tables, judged);
    const far = best.step > LONG_STEP ? ', long enough to look at' : '';
    note(mech, `lens ${seat.id} carried ${best.step} further out${far}`);
  }
}

/** The locations whose ordinary seats hold guns which touch or are blocked. */
function clashing(state: ISearchState): MechLocation[] {
  const ordinary = new Map(state.seats.map((s) => [s.id, s.location]));
  const found = new Set<MechLocation>();
  for (const group of state.groups)
    for (const issue of issuesOf(state.outcome(group))) {
      const [, rest] = / (?:collision|blocked):(.+)$/.exec(issue) ?? [];
      for (const part of rest?.split('/') ?? []) {
        const location = ordinary.get(part.replace(/\[.*$/, ''));
        if (location) found.add(location);
      }
    }
  return [...found];
}

/** Where the app puts a loadout, without drawing any of it. */
const placed = (input: Parameters<typeof assembleCustomMount>[0]) =>
  assembleCustomMount(input, () => ({ supports: [], weapons: [] }));

/** The seats on which the print's own variant has a gun in a printed socket. */
function socketed(
  state: ISearchState,
  mech: IMech,
  tables: Tables,
): Set<string> {
  const loadout = mech.rows.find((r) => r.stockId === mech.stockId)!.loadout;
  return new Set(
    LEVELS.flatMap((level) => {
      const { placements } = placed({
        assetId: mech.printId,
        level,
        bodySurfaces: [],
        table: tables[level],
        loadout,
        tonnage: mech.tonnage,
      });
      const seats = customMountSeats(tables[level]);
      return [
        ...collarMatches(mech.paired[level], seats, placements).keys(),
      ].map((seat) => seat.id);
    }),
  );
}

/** Whether these limits would take a gun of the print's own variant out of a
 * printed socket once a point is free for it, which the gallery refuses. */
function emptiesSocket(
  state: ISearchState,
  mech: IMech,
  limits: ReadonlyMap<string, readonly ICrowding[]>,
  location: MechLocation,
): boolean {
  const tables = state.tables();
  const roomy = Object.fromEntries(
    LEVELS.map((level) => {
      const seats = customMountSeats(tables[level]);
      const at = seats.find((s) => s.location === location && !s.extraPoint)!;
      // Room for every gun which may leave, far from any socket.
      const spare = seats.map((_, i) => ({
        ...at,
        id: 'spare-' + i,
        anchor: {
          ...at.anchor,
          seatId: 'spare-' + i,
          rest: { ...at.anchor.rest, origin: [0, 0, 1000] as const },
        },
        extraPoint: { width: 1e3, height: 1e3, length: 1e3 },
      }));
      const hardpoints = [
        ...tables[level].hardpoints.map((s) => {
          const crowded = limits.get(s.id);
          return crowded ? { ...s, crowded } : s;
        }),
        ...spare,
      ];
      return [level, { ...tables[level], hardpoints }];
    }),
  ) as unknown as Tables;
  const before = socketed(state, mech, tables);
  const after = socketed(state, mech, roomy);
  return [...before].some((id) => !after.has(id));
}

/**
 * The limits without any stated by a kept seat: a limit of two seats is then
 * stated by the other one, and one of a kept seat alone is not stated.
 */
export function limitsBeside(
  limits: ReadonlyMap<string, readonly ICrowding[]>,
  keptSeats: ReadonlySet<string>,
): Map<string, ICrowding[]> {
  const found = new Map<string, ICrowding[]>();
  const add = (id: string, limit: ICrowding) =>
    found.set(id, [...(found.get(id) ?? []), limit]);
  for (const [id, own] of limits)
    for (const limit of own)
      if (!keptSeats.has(id)) add(id, limit);
      else if (limit.with !== undefined && !keptSeats.has(limit.with))
        add(limit.with, { ...limit, with: id });
  return found;
}

/** Each limit of two seats with the place its partner stands at now. */
function placedLimits(
  state: ISearchState,
  limits: readonly ICrowding[],
): IPointLimit[] {
  const seats = customMountSeats(state.tables().studio);
  return limits.map((limit) =>
    limit.with === undefined
      ? limit
      : {
          ...limit,
          at: seats.find((s) => s.id === limit.with)!.anchor.rest.origin,
        },
  );
}

/** Write the measured limits of every clashing location, where they add no
 * issue of their own. */
function limitSeats(state: ISearchState, mech: IMech): void {
  for (const location of clashing(state)) {
    if (state.late()) return;
    let measured = measureLimits(state, mech, location);
    if (emptiesSocket(state, mech, measured.limits, location)) {
      const kept = socketed(state, mech, state.tables());
      measured = measureLimits(state, mech, location, kept);
      note(mech, `${location}: the guns in its printed sockets stay there`);
      // Only the sockets of this location hold its guns where they are.
      for (const { id, location: own } of state.seats)
        if (own === location && kept.has(id))
          state.stuck.set(
            id,
            'the print’s own variant would leave a printed socket empty',
          );
    }
    const { untold } = measured;
    const limits = limitsBeside(measured.limits, state.keptSeats);
    for (const [id, own] of measured.limits)
      if (state.keptSeats.has(id) && own.some((l) => l.with === undefined))
        state.stuck.set(id, 'a person kept this seat, which gets no limit');
    for (const id of untold)
      state.stuck.set(id, 'no limit tells its touching guns from clear ones');
    if (!limits.size) continue;
    const entries = [...limits].map(([id, crowded]) => ({
      ...entryOf(state, id),
      crowded: placedLimits(state, crowded),
    }));
    const trial = trialOf(state, entries);
    if (trial) state.accept(trial.next, trial.tables, trial.judged);
    else
      for (const id of limits.keys())
        state.stuck.set(id, 'parting its guns in this order adds a fault');
  }
}

/** Where every stock gun goes with these tables. */
function drawn(state: ISearchState, mech: IMech, tables: Tables): string {
  return JSON.stringify(
    state.groups.flatMap((group) =>
      LEVELS.map((level) => {
        const { placements } = placed({
          assetId: mech.printId,
          level,
          bodySurfaces: [],
          table: tables[level],
          loadout: group.loadout,
          tonnage: mech.tonnage,
        });
        return placements.map((p) => [p.instanceId, p.hardpointId]).sort();
      }),
    ),
  );
}

/** Whether an entry states anything about its seat. */
const says = (p: ISeatPoint) =>
  !!(p.extraPoint || p.moved || p.crowded?.length || p.muzzle !== undefined);

/**
 * Name the seats whose guns still wait for a point, drop the limits of a
 * location where no stock gun leaves a seat, and give each entry what the
 * committed file already states about its seat.
 */
function settleLimits(state: ISearchState, mech: IMech): void {
  for (const group of state.groups) {
    const { crowdedOut = [], placements } = placed({
      assetId: mech.printId,
      level: MountLevel.Studio,
      bodySurfaces: [],
      table: state.tables().studio,
      loadout: group.loadout,
      tonnage: mech.tonnage,
    });
    for (const p of placements)
      if (crowdedOut.includes(p.instanceId))
        state.stuck.set(
          p.hardpointId,
          'a gun stands too close here and no extra connection point which holds it was found',
        );
  }
  const limited = new Set(
    state.points.filter((p) => p.crowded).map((p) => p.location),
  );
  for (const location of limited) {
    const next = state.points
      .map((p) => {
        if (p.location !== location || !p.crowded) return p;
        const { crowded: _, ...rest } = p;
        return rest;
      })
      .filter(says);
    const tables = state.judge.tables(next);
    if (typeof tables === 'string') continue;
    if (drawn(state, mech, tables) === drawn(state, mech, state.tables()))
      state.accept(next, tables, new Map());
  }
  const committed = new Map(
    (readPointsFile(mech.printId)?.seats ?? []).map((s) => [s.id, s]),
  );
  // Nothing is judged after this: the committed move of a seat is already in
  // the tables, and only the written file has to carry it again.
  const written = state.points.map((p) => {
    const old = committed.get(p.id);
    if (!old || p.extraPoint) return p;
    const { crowded, muzzle } = p;
    return {
      ...old,
      ...(crowded ? { crowded } : {}),
      ...(muzzle === undefined ? {} : { muzzle }),
    };
  });
  state.accept(written, state.tables(), new Map());
}

/**
 * Do what can be done on the seats there are, with `fill` choosing the extra
 * points. Returns what to call once all of them are chosen.
 */
export function relieveTouching(
  state: ISearchState,
  mech: IMech,
  fill: (only?: ReadonlySet<MechLocation>) => void,
): () => void {
  separateTouching(state);
  fill();
  liftLenses(state, mech);
  limitSeats(state, mech);
  fill(new Set(state.points.filter((p) => p.crowded).map((p) => p.location)));
  return () => settleLimits(state, mech);
}
