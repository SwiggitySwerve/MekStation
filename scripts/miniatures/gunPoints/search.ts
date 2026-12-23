/**
 * Choose one set of connection points for a print which serves all its stock
 * variants: add extra points, one at a time, where guns have no point or should
 * leave a crowded seat, and see to guns which touch or are blocked
 * (relief.ts). A step is kept only when the gallery's check finds something
 * solved and nothing new.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { ISeatPoint } from '../mounts/points';
import type { IMech } from './mech';

import { Refusal } from './face';
import { gunShape, type IGunShape } from './gunShape';
import {
  newIssues,
  noWorse,
  type IGun,
  type ILoadoutGroup,
  type IOutcome,
  type Tables,
} from './judge';
import { relieveTouching } from './relief';
import { mirrored, type IPoorSpot, type ISpotCandidate } from './spots';
import {
  createState,
  MISFIT,
  REFUSED,
  seatPoint,
  type IRefusedSpot,
} from './state';

/** What was looked at for one location and facing. */
export interface ISearchNote {
  readonly location: MechLocation;
  readonly facing: HardpointFacing;
  aims: number;
  looked: number;
  tried: number;
  outOfTime: boolean;
  /** Spots left out because a person refused them; none was tried. */
  byPerson: number;
  /** The best looking spot which holds the gun and looks stuck on. */
  poor?: IPoorSpot;
  /** Spots refused by the armor, and spots refused by the live check. */
  readonly refused: Map<string, number>;
  readonly failed: Map<string, number>;
}

export interface ISearchResult {
  /** The new and moved seats, empty when nothing was found. */
  readonly points: readonly ISeatPoint[];
  readonly tables: Tables;
  readonly notes: ReadonlyMap<string, ISearchNote>;
  /** Why guns which touch or are blocked stayed so, by seat. */
  readonly stuck: ReadonlyMap<string, string>;
  /** The time of the print ran out, so more time may find more. */
  readonly outOfTime: boolean;
}

/** Spots tried with the live check for one gun size. */
const MOST_TRIES = 70;
const MOST_EXTRAS = 8;
/** The order in which locations are filled; mirrored ones follow each other. */
const ORDER = ['Torso', 'Arm', 'Head', 'Leg'];

export const noteKey = (location: string, facing: HardpointFacing): string =>
  location + '|' + facing;

export const facingOf = ({ mount }: IGun): HardpointFacing =>
  mount.isRearMounted ? HardpointFacing.REAR : HardpointFacing.FRONT;

const count = (map: Map<string, number>, key: string) =>
  map.set(key, (map.get(key) ?? 0) + 1);

const KINDS: readonly (readonly [string, string])[] = [
  ['collision:', 'it touches another gun'],
  ['blocked:', 'a muzzle is blocked'],
  ['floating:', 'the gun floats'],
  ['twist:', 'it hits the mech when the torso turns'],
  ['cross-group:', 'it reaches into the other half of the body'],
  [MISFIT, 'a gun would hang in the air or sit in the armor there'],
];
const describe = (issue: string) =>
  KINDS.find(([prefix]) => issue.startsWith(prefix))?.[1] ?? issue;

export function searchPoints(
  mech: IMech,
  seconds: number,
  refused: readonly IRefusedSpot[] = [],
  keptSeats: ReadonlySet<string> = new Set(),
): ISearchResult {
  const state = createState(mech, seconds, refused, keptSeats);
  const { judge, spots, groups, sizing, seats, points, stuck } = state;
  const notes = new Map<string, ISearchNote>();

  // ---------- extra points ----------

  const prefixOf = (location: MechLocation, facing: HardpointFacing) =>
    seats.find(
      (s) => s.location === location && s.facing === facing && !s.extraPoint,
    )?.id ??
    location
      .split(' ')
      .map((w) => w[0].toLowerCase())
      .join('') +
      '-' +
      facing;

  function nextId(prefix: string): string {
    const taken = [...customMountSeats(state.tables().studio), ...points]
      .filter((s) => s.id.startsWith(prefix + '-extra-'))
      .map((s) => Number(s.id.slice(prefix.length + 7)));
    return prefix + '-extra-' + (Math.max(0, ...taken) + 1);
  }

  /** The extra point of a spot at both levels, or why it cannot be one. */
  function pointAt(
    { aim, x, z, foot }: Pick<ISpotCandidate, 'aim' | 'x' | 'z' | 'foot'>,
    shape: IGunShape,
    styles: readonly ModuleStyle[],
    location: MechLocation,
    facing: HardpointFacing,
    id: string,
  ): ISeatPoint | string {
    const origins = {} as Record<MountLevel, FrameVec3>;
    for (const level of LEVELS) {
      const there = spots.settle(level, aim, shape, x, z, location);
      if (typeof there === 'string') return `at ${level} level, ${there}`;
      if (there.foot.sample.section !== foot.sample.section)
        return 'the two detail levels disagree on the section';
      if (there.held === undefined) return Refusal.Loose;
      origins[level] = there.face.world(x, there.held, z);
    }
    const { section, group } = foot.sample;
    return {
      ...seatPoint({ id, section, location, facing, group }, aim, origins),
      extraPoint: state.claim(shape, styles),
      existing: false,
    };
  }

  /** Put one point of this candidate on trial; true when it is kept. */
  function trySpot(
    candidate: ISpotCandidate,
    shape: IGunShape,
    styles: readonly ModuleStyle[],
    location: MechLocation,
    facing: HardpointFacing,
    demanding: readonly ILoadoutGroup[],
    note: ISearchNote,
  ): boolean {
    const id = nextId(prefixOf(location, facing));
    const point = pointAt(candidate, shape, styles, location, facing, id);
    if (typeof point === 'string') {
      count(note.failed, point);
      return false;
    }
    const next = [...points, point];
    const trial = judge.tables(next);
    if (trial === REFUSED) {
      // The other level's place is refused: nothing was tried.
      note.tried--;
      note.byPerson++;
      return false;
    }
    if (typeof trial === 'string') {
      count(note.failed, trial);
      return false;
    }
    if (!judge.sound(trial)) {
      count(note.failed, 'it costs the gallery record a seat check');
      return false;
    }
    const gains = demanding.filter(
      (g) => judge.arrange(trial, g).open.length < state.outcome(g).open.length,
    );
    if (!gains.length) {
      count(note.failed, 'no gun went to it');
      return false;
    }
    const judged = state.judged();
    const affected = state.having(new Set([location]));
    for (const group of new Set([...gains, ...affected])) {
      const after = judge.judge(trial, group);
      const before = state.outcome(group);
      if (!noWorse(before, after)) {
        const fresh = newIssues(before, after);
        // Another stock gun took the point: search the spot for it too.
        const also = fresh.includes(MISFIT + id)
          ? after.placed
              .filter((p) => p.seatId === id && !styles.includes(p.gun.style))
              .map((p) => p.gun.style)
          : [];
        if (also.length) {
          const wider = [...new Set([...styles, ...also])];
          return trySpot(
            candidate,
            gunShape(wider, sizing),
            wider,
            location,
            facing,
            demanding,
            note,
          );
        }
        count(
          note.failed,
          fresh.length ? describe(fresh[0]) : 'another gun loses its point',
        );
        return false;
      }
      judged.set(group, after);
    }
    // Groups without a gun here keep what was judged for them.
    state.accept(next, trial, judged);
    return true;
  }

  /** The sets of styles one point could serve: the most styles first, then
   * the set which more loadouts wait for. */
  function sharing(
    styles: readonly ModuleStyle[],
    waiting: readonly (readonly IGun[])[],
  ): ModuleStyle[][] {
    // A location rarely waits for more; further styles get their own turn.
    const few = styles.slice(0, 5);
    const wanting = (set: readonly ModuleStyle[]) =>
      waiting.filter((guns) => guns.some((gun) => set.includes(gun.style)))
        .length;
    return Array.from({ length: (1 << few.length) - 1 }, (_, i) =>
      few.filter((_, bit) => (i + 1) & (1 << bit)),
    ).sort((a, b) => b.length - a.length || wanting(b) - wanting(a));
  }

  /** The open guns which an extra point could take. */
  const wanting = ({ open, shared }: IOutcome) =>
    open.filter((gun) => !shared.includes(gun));
  const openAt = (
    g: ILoadoutGroup,
    location: MechLocation,
    facing: HardpointFacing,
  ) =>
    wanting(state.outcome(g)).filter(
      (gun) => gun.mount.location === location && facingOf(gun) === facing,
    );
  const waiting = (location: MechLocation, facing: HardpointFacing) =>
    groups.filter((g) => openAt(g, location, facing).length);
  const seatsAt = (location: MechLocation, facing: HardpointFacing) =>
    state
      .standing(state.having(new Set([location])))
      .map((s) => s.seat)
      .filter((s) => s.location === location && s.facing === facing);

  const emptyNote = (
    location: MechLocation,
    facing: HardpointFacing,
  ): ISearchNote => ({
    location,
    facing,
    aims: 0,
    looked: 0,
    tried: 0,
    outOfTime: false,
    byPerson: 0,
    refused: new Map(),
    failed: new Map(),
  });

  /** Where both sides wait, put the exact mirror image of a kept spot on the
   * other side at once, so that the pair is solved together. */
  function mirrorSpot(
    candidate: ISpotCandidate,
    shape: IGunShape,
    styles: readonly ModuleStyle[],
    location: MechLocation,
    facing: HardpointFacing,
  ): void {
    const twin = mirrored(location);
    if (!twin) return;
    const demanding = waiting(twin, facing);
    if (!demanding.length) return;
    const image = spots.image(
      {
        location: twin,
        facing,
        shape,
        standing: state.standing(demanding),
        twins: seatsAt(location, facing),
        twinNeeds: !!waiting(location, facing).length,
      },
      candidate,
    );
    const note = emptyNote(twin, facing);
    if (image) trySpot(image, shape, styles, twin, facing, demanding, note);
  }

  function fill(location: MechLocation, facing: HardpointFacing): void {
    const key = noteKey(location, facing);
    // A second pass, after limits, adds to what the first one saw.
    const note = notes.get(key) ?? emptyNote(location, facing);
    const open = (g: ILoadoutGroup) => openAt(g, location, facing);
    for (let added = 0; added < MOST_EXTRAS; added++) {
      const demanding = waiting(location, facing);
      if (!demanding.length) break;
      notes.set(key, note);
      // Only what this pass sees still holds: points have been added since.
      note.poor = undefined;
      const volume = (style: ModuleStyle) => {
        const box = gunExtents(style, MountLevel.Studio, sizing);
        return box.width * box.height * box.length;
      };
      const styles = [
        ...new Set(demanding.flatMap((g) => open(g).map((gun) => gun.style))),
      ].sort((a, b) => volume(b) - volume(a) || a.localeCompare(b));
      const twin = mirrored(location);
      const stands = state.standing(demanding);
      const twins = twin ? seatsAt(twin, facing) : [];
      let kept = false;
      // A point for all of them first, then for ever fewer of them.
      for (const set of sharing(styles, demanding.map(open))) {
        const shape = gunShape(set, sizing);
        if (kept || state.late()) break;
        const list = spots.find({
          location,
          facing,
          shape,
          standing: stands,
          twins,
          twinNeeds: !!twin && !!waiting(twin, facing).length,
        });
        note.aims = Math.max(note.aims, list.aims);
        note.looked += list.looked;
        for (const [why, n] of list.refused)
          note.refused.set(why, (note.refused.get(why) ?? 0) + n);
        if (list.poor && !(note.poor && note.poor.score <= list.poor.score))
          note.poor = list.poor;
        const allowed = list.candidates.filter(({ aim, x, z, foot }) => {
          const face = spots.face(MountLevel.Studio, aim)!;
          if (!state.refuses(location, face.world(x, foot.depth, z)))
            return true;
          note.byPerson++;
          return false;
        });
        for (const candidate of allowed.slice(0, MOST_TRIES)) {
          if (state.late()) break;
          note.tried++;
          kept = trySpot(
            candidate,
            shape,
            set,
            location,
            facing,
            demanding,
            note,
          );
          if (kept) {
            mirrorSpot(candidate, shape, set, location, facing);
            break;
          }
        }
      }
      if (!kept) break;
    }
    if (state.late()) note.outOfTime = true;
  }

  // ---------- numbering ----------

  /** Extra points are numbered nearest the first gun first. */
  function renumber(): void {
    const by = new Map<string, ISeatPoint[]>();
    for (const p of points)
      if (p.extraPoint) {
        const prefix = p.id.replace(/-extra-\d+$/, '');
        by.set(prefix, [...(by.get(prefix) ?? []), p]);
      }
    for (const [prefix, own] of by) {
      const first = seats.find((s) => s.id === prefix);
      if (!first || own.length < 2) continue;
      const far = (p: ISeatPoint) =>
        Math.hypot(
          ...p.anchor.rest.origin.map(
            (v, i) => v - first.anchor.rest.origin[i],
          ),
        );
      const ids = own.map((p) => p.id);
      const names = new Map(
        [...own].sort((a, b) => far(a) - far(b)).map((p, i) => [p.id, ids[i]]),
      );
      const next = points.map((p) => {
        const id = names.get(p.id);
        return id ? { ...p, id, anchor: { ...p.anchor, seatId: id } } : p;
      });
      const trial = judge.tables(next);
      if (typeof trial === 'string' || !judge.sound(trial)) continue;
      const judged = new Map(
        groups.map((g) => [g, judge.judge(trial, g)] as const),
      );
      if (groups.every((g) => noWorse(state.outcome(g), judged.get(g)!)))
        state.accept(next, trial, judged);
    }
  }

  const rank = (location: string) =>
    ORDER.findIndex((part) => location.includes(part)) + 1 || ORDER.length + 1;
  /** Fill every location which has open guns, or only those named. */
  function fillOpen(only?: ReadonlySet<MechLocation>): void {
    const wanted = new Map<string, [MechLocation, HardpointFacing]>();
    for (const group of groups)
      for (const gun of wanting(state.outcome(group))) {
        const location = gun.mount.location as MechLocation;
        if (only && !only.has(location)) continue;
        wanted.set(noteKey(location, facingOf(gun)), [location, facingOf(gun)]);
      }
    for (const [location, facing] of [...wanted.values()].sort(
      ([a, f], [b, g]) =>
        rank(a) - rank(b) || f.localeCompare(g) || a.localeCompare(b),
    ))
      fill(location, facing);
  }

  const settleRelief = relieveTouching(state, mech, fillOpen);
  renumber();
  settleRelief();
  return {
    points,
    tables: state.tables(),
    notes,
    stuck,
    outOfTime: state.cut(),
  };
}
