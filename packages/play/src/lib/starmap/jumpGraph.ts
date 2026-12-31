/**
 * Which systems a JumpShip can reach from another one, by which way, and how
 * long it recharges at each stop.
 */
import { itemAt } from '@/utils/indexed';

import type {
  IStarMapFile,
  StarMapStar,
  StarMapTimeline,
  StarMapWorldRow,
} from './starMapFile';

import { dayOf, valueOn } from './starMapFile';

/**
 * Hours a JumpShip recharges at a stop: 141 plus the star's class number
 * (MekHQ StarType.java:248-268), at most 176 where a recharge station stands,
 * and at most 10 anywhere on a command circuit (PlanetarySystem.java:82,
 * 708-715).
 */
function rechargeHours(
  star: StarMapStar,
  hasStation: boolean,
  onCircuit: boolean,
): number {
  const limit = onCircuit ? 10 : hasStation ? 176 : Infinity;
  return Math.ceil(Math.min(limit, 141 + star));
}

/**
 * Kilometres from a star to its jump point, ten to a spectral class from B0 to
 * M9 (MekHQ e7adc2c6f StarUtil.java:146-162). Class O has none: it is endless.
 */
// prettier-ignore
const JUMP_POINT_KM = [
  347840509855, 282065439915, 229404075188, 187117766777, 153063985045,
  125563499718, 103287722257, 85198295036, 70467069133, 58438309136,
  48590182199, 40506291619, 33853487850, 28364525294, 23824470101,
  20060019532, 16931086050, 14324152109, 12147004515, 10324556364,
  8795520975, 7509758447, 6426154651, 5510915132, 4736208289,
  4079054583, 3520442982, 3044611112, 2638462416, 2291092549,
  1993403717, 1737789950, 1517879732, 1328325100, 1164628460,
  1023000099, 900240718, 793644393, 700918272, 620115976,
  549582283, 487907078, 433886958, 386493164, 344844735,
  308186014, 275867748, 247331200, 222094749, 199742590,
  179915179, 162301133, 146630374, 132668292, 120210786,
  109080037, 99120895, 90197803, 82192147, 75000000,
];
const STANDARD_GRAVITY = 9.80665;

/**
 * Days from orbit to the jump point at 1 g, turning over half way (MekHQ
 * Planet.java:823-826). The map has no orbit radius, so only the star's
 * distance counts (Planet.java:829-836 adds the orbit, about 1% near a G star).
 */
function daysFromStar(star: StarMapStar): number {
  const km = JUMP_POINT_KM[star - 10] ?? Infinity;
  return Math.sqrt((km * 1000) / STANDARD_GRAVITY) / 43_200;
}

export interface IRouteStop {
  /** Absent at an empty point between systems. */
  readonly systemId?: string;
  readonly name: string;
  readonly position: { readonly x: number; readonly y: number };
}

/** A stop of a route on the date it was planned for. */
export interface IRechargeStop extends IRouteStop {
  /** What a JumpShip waits here before it can jump on. */
  readonly rechargeHours: number;
  readonly hasRechargeStation: boolean;
}

/** Whether a jump from one system, or an empty point, may not end in another. */
export type BarredJump = (fromId: string | undefined, toId: string) => boolean;

export interface IJumpGraph {
  /** Days from the system's planet to its jump point at 1 g. */
  daysToJumpPoint(id: string): number | undefined;
  /**
   * Jumps from `fromId` to `toId` along `routeBetween`; undefined when there
   * is no way.
   */
  jumpsBetween(
    fromId: string,
    toId: string,
    rangeLy: number,
    date: Date,
  ): number | undefined;
  /**
   * The quickest way on `date`, both ends included: the fewest recharge hours
   * at the stops between them, as MekHQ plans it (Campaign.java:4409,
   * RouteAlternativesPlanner.java:294-371). Equal ways go by the fewest jumps,
   * then the shortest. It may stop at empty points MegaMek puts between far
   * systems. It makes no jump `barred` names. On a command circuit the waits
   * are the short ones, and the way is planned with them.
   */
  routeBetween(
    fromId: string,
    toId: string,
    rangeLy: number,
    date: Date,
    barred?: BarredJump,
    onCircuit?: boolean,
  ): readonly IRechargeStop[] | undefined;
}

interface IField {
  readonly from: number;
  readonly rangeLy: number;
  readonly day: number;
  readonly onCircuit: boolean;
  /** Jumps from `from`, -1 when out of reach. */
  readonly jumps: Int32Array;
  readonly previous: Int32Array;
}

export function createJumpGraph(
  { worlds, jumpPoints }: Pick<IStarMapFile, 'worlds' | 'jumpPoints'>,
  nameOn: (row: StarMapWorldRow, day: number) => string = ([, name]) => name,
): IJumpGraph {
  const stops: readonly IRouteStop[] = [
    ...worlds.map(([systemId, name, , x, y]) => ({
      systemId,
      name,
      position: { x, y: -y },
    })),
    ...jumpPoints.map(([id, x, y]) => ({
      name: `Jump Point ${id}`,
      position: { x, y: -y },
    })),
  ];
  // Empty points have a star of their own and no stations.
  const stars = [
    ...worlds.map((row) => row[9]),
    ...jumpPoints.map((row) => row[3]),
  ];
  const stations: readonly StarMapTimeline[] = worlds.map((row) => row[10]);
  const hasStation = (index: number, day: number): boolean =>
    valueOn(stations[index] ?? [], day) === 1;
  const hoursAt = (index: number, day: number, onCircuit: boolean): number =>
    rechargeHours(itemAt(stars, index), hasStation(index, day), onCircuit);
  const cells = stops.map(({ position }, index) => ({ index, position }));
  const indexById = new Map(worlds.map(([id], index) => [id, index]));
  /** A retired world can be left but not entered. */
  const isClosed = (index: number): boolean => worlds[index]?.[2] === -1;

  /** The stops in each square of the map as wide as one jump. */
  function squaresOf(
    rangeLy: number,
  ): (position: IRouteStop['position']) => typeof cells {
    const squares = new Map<string, typeof cells>();
    const columnOf = (value: number): number => Math.floor(value / rangeLy);
    cells.forEach((cell) => {
      const { position } = cell;
      const key = `${columnOf(position.x)},${columnOf(position.y)}`;
      const square = squares.get(key);
      if (square) square.push(cell);
      else squares.set(key, [cell]);
    });
    return ({ x, y }) => {
      return [-1, 0, 1].flatMap((dx) =>
        [-1, 0, 1].flatMap(
          (dy) => squares.get(`${columnOf(x) + dx},${columnOf(y) + dy}`) ?? [],
        ),
      );
    };
  }

  /**
   * Every stop's way from `from`, in order of the recharge hours to get there.
   * A wait is never zero, so once the origin's neighbours are in, every stop
   * of one hour count is settled before any of them is left.
   */
  function fieldFrom(
    from: number,
    rangeLy: number,
    day: number,
    onCircuit: boolean,
    barred?: BarredJump,
  ): IField {
    const near = squaresOf(rangeLy);
    const hours = new Int32Array(stops.length).fill(-1);
    const jumps = new Int32Array(stops.length).fill(-1);
    const previous = new Int32Array(stops.length).fill(-1);
    const light = new Float64Array(stops.length);
    hours[from] = 0;
    jumps[from] = 0;
    /** The stops found so far, by their hours. */
    const waiting: number[][] = [];

    function leave(here: number, wait: number): void {
      const origin = itemAt(stops, here).position;
      const { x, y } = origin;
      // Number() leaves the value as it is; only the type changes.
      const total = Number(hours[here]) + wait;
      const count = Number(jumps[here]) + 1;
      const lightHere = Number(light[here]);
      for (const { index: there, position } of near(origin)) {
        const known = Number(hours[there]);
        if (there === from || isClosed(there)) continue;
        if (known !== -1 && known < total) continue;
        const leg = Math.hypot(position.x - x, position.y - y);
        if (leg > rangeLy) continue;
        const id = barred && stops[there]?.systemId;
        if (id && barred(stops[here]?.systemId, id)) continue;
        if (known === total) {
          const most = Number(jumps[there]);
          if (most < count) continue;
          if (most === count && Number(light[there]) <= lightHere + leg) {
            continue;
          }
        } else {
          (waiting[total] ??= []).push(there);
        }
        hours[there] = total;
        jumps[there] = count;
        previous[there] = here;
        light[there] = lightHere + leg;
      }
    }

    // The JumpShip leaves the start charged.
    leave(from, 0);
    // The list grows while it is read.
    for (let total = 0; total < waiting.length; total++) {
      for (const here of waiting[total] ?? []) {
        // A quicker way found later moved this stop to fewer hours.
        if (hours[here] === total) {
          leave(here, hoursAt(here, day, onCircuit));
        }
      }
    }
    return { from, rangeLy, day, onCircuit, jumps, previous };
  }

  // A player looks at many destinations from one place.
  let last: IField | undefined;
  function field(
    fromId: string,
    rangeLy: number,
    day: number,
    onCircuit: boolean,
  ): IField | undefined {
    const from = indexById.get(fromId);
    if (from === undefined) return undefined;
    if (
      last?.from !== from ||
      last.rangeLy !== rangeLy ||
      last.day !== day ||
      last.onCircuit !== onCircuit
    ) {
      last = fieldFrom(from, rangeLy, day, onCircuit);
    }
    return last;
  }

  return {
    daysToJumpPoint(id) {
      const index = indexById.get(id);
      return index === undefined
        ? undefined
        : daysFromStar(itemAt(stars, index));
    },
    jumpsBetween(fromId, toId, rangeLy, date) {
      const to = indexById.get(toId);
      const jumps =
        to === undefined
          ? -1
          : (field(fromId, rangeLy, dayOf(date), false)?.jumps[to] ?? -1);
      return jumps === -1 ? undefined : jumps;
    },
    routeBetween(fromId, toId, rangeLy, date, barred, onCircuit = false) {
      const from = indexById.get(fromId);
      const to = indexById.get(toId);
      const day = dayOf(date);
      // A barred search is one campaign's; only the open one is kept.
      const ways =
        barred && from !== undefined
          ? fieldFrom(from, rangeLy, day, onCircuit, barred)
          : field(fromId, rangeLy, day, onCircuit);
      if (to === undefined || !ways || ways.jumps[to] === -1) return undefined;
      const route: IRechargeStop[] = [];
      for (let at = to; at !== -1; at = itemAt(ways.previous, at)) {
        const stop = itemAt(stops, at);
        const row = worlds[at];
        route.unshift({
          ...stop,
          name: row ? nameOn(row, day) : stop.name,
          rechargeHours: hoursAt(at, day, onCircuit),
          hasRechargeStation: hasStation(at, day),
        });
      }
      return route;
    },
  };
}
