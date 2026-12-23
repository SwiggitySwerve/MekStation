/**
 * The points chosen so far for one print, and what the gallery says with them.
 * A step is only ever taken as a whole set which was judged.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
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

import {
  createJudge,
  loadoutGroups,
  type IJudge,
  type ILoadoutGroup,
  type IOutcome,
  type Tables,
} from './judge';
import { createSpots, type IAim, type ISpots, type IStanding } from './spots';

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

export function createState(mech: IMech, seconds: number): ISearchState {
  const started = Date.now();
  const judge = createJudge(mech);
  const groups = loadoutGroups(mech);
  const sizing: IGunSizing = {
    tonnage: mech.tonnage,
    chassisId: mech.printId,
  };
  const points: ISeatPoint[] = [];
  let tables: Tables = mech.tables;
  let outcomes = new Map<ILoadoutGroup, IOutcome>();

  /** The guns which stand on seats in these groups, at their largest. */
  function standing(of: readonly ILoadoutGroup[]): IStanding[] {
    const found = new Map<string, IStanding>();
    const all = customMountSeats(tables.studio);
    for (const group of of)
      for (const { seatId, gun } of judge.arrange(tables, group).placed) {
        const seat = all.find((s) => s.id === seatId)!;
        const box = gunExtents(gun.style, MountLevel.Studio, sizing);
        const known = found.get(seatId);
        found.set(seatId, {
          seat,
          width: Math.max(known?.width ?? 0, box.width),
          height: Math.max(known?.height ?? 0, box.height),
        });
      }
    return [...found.values()];
  }

  return {
    judge,
    spots: createSpots(mech),
    groups,
    sizing,
    seats: customMountSeats(mech.tables.studio),
    points,
    stuck: new Map(),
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
    late: () => Date.now() - started > seconds * 1000,
  };
}
