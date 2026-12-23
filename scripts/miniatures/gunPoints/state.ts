/**
 * The points chosen so far for one print, and what the gallery says with them.
 * A step is only ever taken as a whole set which was judged.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  gunExtents,
  type IGunSizing,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  HardpointAnchorKind,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { ISeatPoint } from '../mounts/points';
import type { IMech } from './mech';

import { createHang, hangsBeyondHeel } from '../gallery/gunBacks';
import { NICKED } from './face';
import { gunShape, type IGunShape } from './gunShape';
import {
  createJudge,
  loadoutGroups,
  type IJudge,
  type ILoadoutGroup,
  type IOutcome,
  type IPlacedOn,
  type Tables,
} from './judge';
import { createSpots, type IAim, type ISpots, type IStanding } from './spots';

type IExtraPoint = NonNullable<ISeatHardpoint['extraPoint']>;

/** A spot which a person has turned down. */
export interface IRefusedSpot {
  readonly origin: readonly number[];
  readonly location: string;
  readonly why: string;
}

/** No point goes this close to a refused one of its location. */
export const REFUSED_WITHIN = 1.5;
export const REFUSED = 'a person refused a spot this close';
/** A gun on a new point which stands wrong there: with its back in the air,
 * as the gallery measures it, or, where the search never looked for it, too
 * far in the armor. */
export const MISFIT = 'misfit:';

export interface ISearchState {
  readonly judge: IJudge;
  readonly spots: ISpots;
  readonly groups: readonly ILoadoutGroup[];
  readonly sizing: IGunSizing;
  /** The seats of the committed table, without any of this search. */
  readonly seats: readonly ISeatHardpoint[];
  /** The new and moved seats so far. */
  readonly points: readonly ISeatPoint[];
  /** Why guns which touch or are blocked stayed so, by seat. */
  readonly stuck: Map<string, string>;
  /** Seats a person kept: not moved, lengthened or given a limit. */
  readonly keptSeats: ReadonlySet<string>;
  /** The claim of a new extra point which was searched for these styles. */
  claim(shape: IGunShape, styles: readonly ModuleStyle[]): IExtraPoint;
  tables(): Tables;
  outcome(group: ILoadoutGroup): IOutcome;
  /** A copy of what was judged, to add a trial's results to. */
  judged(): Map<ILoadoutGroup, IOutcome>;
  accept(
    points: readonly ISeatPoint[],
    tables: Tables,
    judged: Map<ILoadoutGroup, IOutcome>,
  ): void;
  /** The groups with a gun at one of these locations. */
  having(locations: ReadonlySet<string>): ILoadoutGroup[];
  /** The guns which stand on seats in these groups, at their largest. */
  standing(of: readonly ILoadoutGroup[]): IStanding[];
  late(): boolean;
  /** Whether `late` has said so, which cut the search short. */
  cut(): boolean;
  /** Whether a person has turned a spot there down. */
  refuses(location: string, origin: readonly number[]): boolean;
}

const round = (v: number) => Math.round(v * 1000) / 1000 || 0;

/** A seat in the form of a points file. */
export function seatPoint(
  seat: Pick<
    ISeatHardpoint,
    'id' | 'section' | 'location' | 'facing' | 'group'
  >,
  aim: Pick<IAim, 'forward' | 'up'>,
  origins: Record<MountLevel, FrameVec3>,
): ISeatPoint {
  const studio = origins.studio.map(round) as [number, number, number];
  const board = origins.board.map(round) as [number, number, number];
  const { id, section, location, facing, group } = seat;
  const apart = board.some((v, i) => Math.abs(v - studio[i]) > 0.02);
  return {
    id,
    section,
    location,
    facing,
    group,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: {
        origin: studio,
        forward: aim.forward,
        up: aim.up,
        scale: 1,
      },
    },
    ...(apart ? { origins: { board } } : {}),
  };
}

export function createState(
  mech: IMech,
  seconds: number,
  refused: readonly IRefusedSpot[] = [],
  keptSeats: ReadonlySet<string> = new Set(),
): ISearchState {
  const started = Date.now();
  const refuses = (location: string, origin: readonly number[]) =>
    refused.some(
      (spot) =>
        spot.location === location &&
        Math.hypot(...spot.origin.map((v, i) => v - origin[i])) <=
          REFUSED_WITHIN,
    );
  const gallery = createJudge(mech);
  const spots = createSpots(mech);
  const sizing: IGunSizing = {
    tonnage: mech.tonnage,
    chassisId: mech.printId,
  };
  const searched = new WeakMap<IExtraPoint, ReadonlySet<ModuleStyle>>();
  const shapes = new Map<ModuleStyle, IGunShape>();
  const backs = Object.fromEntries(
    LEVELS.map((level) => [
      level,
      createHang({
        body: mech.surfaces[level],
        level,
        tonnage: mech.tonnage,
      }),
    ]),
  ) as Record<MountLevel, ReturnType<typeof createHang>>;

  /** The new points with a gun which stands wrong there. */
  function misfits(
    table: Tables[MountLevel],
    level: MountLevel,
    placed: readonly IPlacedOn[],
  ): string[] {
    const seats = customMountSeats(table);
    return placed.flatMap(({ seatId, gun }) => {
      const seat = seats.find((s) => s.id === seatId)!;
      const known = seat.extraPoint && searched.get(seat.extraPoint);
      if (!known) return [];
      const drawn = { seat, styles: [gun.style], sizing };
      if (hangsBeyondHeel(backs[level], drawn)) return [MISFIT + seatId];
      if (known.has(gun.style)) return [];
      const { forward, up, origin } = seat.anchor.rest;
      const face = spots.face(level, { forward, up, angle: 0 });
      if (!face) return [];
      let shape = shapes.get(gun.style);
      if (!shape)
        shapes.set(gun.style, (shape = gunShape([gun.style], sizing)));
      const [x, depth, z] = face.local(origin);
      const { clear, held } = spots.bearing(
        level,
        face,
        seat,
        shape,
        x,
        depth,
        z,
      );
      return clear < 1 - NICKED || held < 1 ? [MISFIT + seatId] : [];
    });
  }

  // Added and moved seats alike are asked about here. A seat which keeps its
  // place may be given a muzzle or a limit, wherever a spot was refused.
  const judge: IJudge = {
    ...gallery,
    judge(tables, group) {
      const found = gallery.judge(tables, group);
      const issues = Object.fromEntries(
        LEVELS.map((level) => [
          level,
          [
            ...found.issues[level],
            ...misfits(tables[level], level, found.placed),
          ],
        ]),
      ) as Record<MountLevel, string[]>;
      return { ...found, issues };
    },
    tables: (next) =>
      next.some(
        (p) =>
          (p.extraPoint || p.moved) &&
          refuses(p.location, p.anchor.rest.origin),
      )
        ? REFUSED
        : gallery.tables(next),
  };
  const groups = loadoutGroups(mech);
  const points: ISeatPoint[] = [];
  let tables: Tables = mech.tables;
  let outcomes = new Map<ILoadoutGroup, IOutcome>();

  /** The guns which stand on seats in these groups, at their largest. A seat
   * whose every gun should leave it is still there to line up with. */
  function standing(of: readonly ILoadoutGroup[]): IStanding[] {
    const found = new Map<string, IStanding>();
    const all = customMountSeats(tables.studio);
    const arranged = of.map((group) => judge.arrange(tables, group));
    const add = ({ seatId, gun }: IPlacedOn, leaving: boolean) => {
      const seat = all.find((s) => s.id === seatId)!;
      const box = gunExtents(gun.style, MountLevel.Studio, sizing);
      const known = found.get(seatId);
      // Guns which stay are seen first, and the leaving ones add nothing.
      if (leaving && known && !known.leaving) return;
      found.set(seatId, {
        seat,
        width: Math.max(known?.width ?? 0, box.width),
        height: Math.max(known?.height ?? 0, box.height),
        ...(leaving ? { leaving } : {}),
      });
    };
    for (const { placed } of arranged) for (const on of placed) add(on, false);
    for (const { leaving } of arranged) for (const on of leaving) add(on, true);
    return [...found.values()];
  }

  let cut = false;

  return {
    judge,
    spots,
    groups,
    sizing,
    seats: customMountSeats(mech.tables.studio),
    points,
    stuck: new Map(),
    keptSeats,
    claim(shape, styles) {
      const claim = { ...shape.claim };
      searched.set(claim, new Set(styles));
      return claim;
    },
    tables: () => tables,
    outcome(group) {
      let found = outcomes.get(group);
      if (!found) outcomes.set(group, (found = judge.judge(tables, group)));
      return found;
    },
    judged: () => new Map(outcomes),
    accept(next, nextTables, judged) {
      points.splice(0, points.length, ...next);
      tables = nextTables;
      outcomes = judged;
    },
    having: (locations) =>
      groups.filter((g) =>
        g.guns.some((gun) => locations.has(gun.mount.location!)),
      ),
    standing,
    late() {
      const late = Date.now() - started > seconds * 1000;
      cut ||= late;
      return late;
    },
    cut: () => cut,
    refuses,
  };
}
