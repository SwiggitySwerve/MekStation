/** Which systems a JumpShip can reach from another one, and by which way. */
import type { IStarMapFile } from './starMapFile';

export interface IRouteStop {
  /** Absent at an empty point between systems. */
  readonly systemId?: string;
  readonly name: string;
  readonly position: { readonly x: number; readonly y: number };
}

export interface IJumpGraph {
  /**
   * Jumps from `fromId` to `toId` along `routeBetween`; undefined when there
   * is no way.
   */
  jumpsBetween(
    fromId: string,
    toId: string,
    rangeLy: number,
  ): number | undefined;
  /**
   * The way with the fewest jumps, of those the shortest, both ends included.
   * It may stop at empty points MegaMek puts between far systems.
   */
  routeBetween(
    fromId: string,
    toId: string,
    rangeLy: number,
  ): readonly IRouteStop[] | undefined;
}

interface IField {
  readonly from: number;
  readonly rangeLy: number;
  /** Jumps from `from`, -1 when out of reach. */
  readonly jumps: Int32Array;
  readonly previous: Int32Array;
}

export function createJumpGraph({
  worlds,
  jumpPoints,
}: Pick<IStarMapFile, 'worlds' | 'jumpPoints'>): IJumpGraph {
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
  const indexById = new Map(worlds.map(([id], index) => [id, index]));
  /** A retired world can be left but not entered. */
  const isClosed = (index: number): boolean => worlds[index]?.[2] === -1;

  /** The stops in each square of the map as wide as one jump. */
  function squaresOf(rangeLy: number): (index: number) => readonly number[] {
    const squares = new Map<string, number[]>();
    const columnOf = (value: number): number => Math.floor(value / rangeLy);
    stops.forEach(({ position }, index) => {
      const key = `${columnOf(position.x)},${columnOf(position.y)}`;
      const square = squares.get(key);
      if (square) square.push(index);
      else squares.set(key, [index]);
    });
    return (index) => {
      const { x, y } = stops[index].position;
      return [-1, 0, 1].flatMap((dx) =>
        [-1, 0, 1].flatMap(
          (dy) => squares.get(`${columnOf(x) + dx},${columnOf(y) + dy}`) ?? [],
        ),
      );
    };
  }

  /** Every stop's way from `from`, one jump further at a time. */
  function fieldFrom(from: number, rangeLy: number): IField {
    const near = squaresOf(rangeLy);
    const jumps = new Int32Array(stops.length).fill(-1);
    const previous = new Int32Array(stops.length).fill(-1);
    const light = new Float64Array(stops.length);
    jumps[from] = 0;
    let reached = [from];
    for (let count = 1; reached.length > 0; count++) {
      const next: number[] = [];
      for (const here of reached) {
        const { x, y } = stops[here].position;
        for (const there of near(here)) {
          const isNew = jumps[there] === -1;
          if ((!isNew && jumps[there] !== count) || isClosed(there)) continue;
          const { position } = stops[there];
          const leg = Math.hypot(position.x - x, position.y - y);
          if (leg > rangeLy) continue;
          if (isNew) next.push(there);
          else if (light[there] <= light[here] + leg) continue;
          jumps[there] = count;
          previous[there] = here;
          light[there] = light[here] + leg;
        }
      }
      reached = next;
    }
    return { from, rangeLy, jumps, previous };
  }

  // A player looks at many destinations from one place.
  let last: IField | undefined;
  function field(fromId: string, rangeLy: number): IField | undefined {
    const from = indexById.get(fromId);
    if (from === undefined) return undefined;
    if (last?.from !== from || last.rangeLy !== rangeLy) {
      last = fieldFrom(from, rangeLy);
    }
    return last;
  }

  return {
    jumpsBetween(fromId, toId, rangeLy) {
      const to = indexById.get(toId);
      const jumps =
        to === undefined ? -1 : (field(fromId, rangeLy)?.jumps[to] ?? -1);
      return jumps === -1 ? undefined : jumps;
    },
    routeBetween(fromId, toId, rangeLy) {
      const to = indexById.get(toId);
      const ways = field(fromId, rangeLy);
      if (to === undefined || !ways || ways.jumps[to] === -1) return undefined;
      const route: IRouteStop[] = [];
      for (let at = to; at !== -1; at = ways.previous[at]) {
        route.unshift(stops[at]);
      }
      return route;
    },
  };
}
