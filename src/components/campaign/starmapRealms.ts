/**
 * The land of each realm on the star map, in light-years. A system holds what
 * lies nearer to it than to any other, up to REALM_REACH_LY; a realm is the
 * outline around its systems. Worked out once for a list of systems, then
 * only drawn.
 */
import type { IStarmapDisplaySystem } from './StarmapDisplay.model';

export interface IRealmLoop {
  /** x and y of each corner, one after the other. */
  readonly points: readonly number[];
  /** For each corner, the way into the realm that moves both edges by 1. */
  readonly inward: readonly number[];
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface IRealm {
  /** The owners' colours; several for a disputed realm. */
  readonly colors: readonly string[];
  /** The outline, and the outlines of the holes in it. */
  readonly loops: readonly IRealmLoop[];
  /** A disputed realm's land in stripes, one list for each colour. */
  readonly stripes: readonly (readonly IRealmLoop[])[];
}

/** Half a jump: land of two systems one jump apart meets. */
const REALM_REACH_LY = 15;
/** Between two corners of a round coast, at most. */
const COAST_STEP = Math.PI / 9;
const STRIPE_LY = 3;
/** Corners nearer than this are one corner that two systems worked out. */
const SAME_CORNER_LY = 1e-4;
/** A gap inside a realm smaller than one system's land is closed. */
const SMALL_GAP_LY2 = 600;
const NOBODY = -1;

interface ICorner {
  readonly x: number;
  readonly y: number;
  /** Who is beyond the edge that starts here: a system's index or NOBODY. */
  readonly beyond: number;
}

interface IEdge {
  readonly from: number;
  readonly to: number;
  readonly isCoast: boolean;
}

const cache = new WeakMap<
  readonly IStarmapDisplaySystem[],
  readonly IRealm[]
>();

/** The realms of `systems`; the same list is worked out once. */
export function realmsOf(
  systems: readonly IStarmapDisplaySystem[],
): readonly IRealm[] {
  let realms = cache.get(systems);
  if (!realms) {
    realms = buildRealms(systems.filter(({ isAbandoned }) => !isAbandoned));
    cache.set(systems, realms);
  }
  return realms;
}

export const ownerColors = ({
  color,
  ownerColors: colors,
}: IStarmapDisplaySystem): readonly string[] =>
  colors && colors.length > 1 ? colors : [color];

/** What is left of `land` where `x * nx + y * ny` is at most `limit`. */
function cut(
  land: readonly ICorner[],
  nx: number,
  ny: number,
  limit: number,
  beyond: number,
): readonly ICorner[] {
  const kept: ICorner[] = [];
  land.forEach((a, index) => {
    const b = land[(index + 1) % land.length];
    const outA = a.x * nx + a.y * ny - limit;
    const outB = b.x * nx + b.y * ny - limit;
    if (outA <= 0) kept.push(a);
    if (outA <= 0 === outB <= 0) return;
    const share = outA / (outA - outB);
    kept.push({
      x: a.x + (b.x - a.x) * share,
      y: a.y + (b.y - a.y) * share,
      beyond: outA <= 0 ? beyond : a.beyond,
    });
  });
  return kept;
}

/**
 * One number for a square of a grid: a text key for each lookup took most of
 * the time. Rows from -2^25 to 2^25 keep apart, which is 3,355 light-years
 * each way in squares of SAME_CORNER_LY; the map reaches about 2,000.
 */
const squareKey = (column: number, row: number): number =>
  column * 2 ** 26 + row;

interface INeighbour {
  readonly index: number;
  readonly distance: number;
  /** The direction to it. */
  readonly nx: number;
  readonly ny: number;
}

/** The systems whose land may touch that of the system at `index`. */
function neighboursIn(
  systems: readonly IStarmapDisplaySystem[],
): (index: number) => readonly INeighbour[] {
  const squares = new Map<number, number[]>();
  const squareOf = (value: number): number =>
    Math.floor(value / (2 * REALM_REACH_LY));
  systems.forEach(({ position: { x, y } }, index) => {
    const key = squareKey(squareOf(x), squareOf(y));
    const square = squares.get(key);
    if (square) square.push(index);
    else squares.set(key, [index]);
  });
  return (index) => {
    const { x, y } = systems[index].position;
    return [-1, 0, 1]
      .flatMap((dx) =>
        [-1, 0, 1].flatMap(
          (dy) =>
            squares.get(squareKey(squareOf(x) + dx, squareOf(y) + dy)) ?? [],
        ),
      )
      .flatMap((other) => {
        const dx = systems[other].position.x - x;
        const dy = systems[other].position.y - y;
        const distance = Math.hypot(dx, dy);
        if (other === index || distance >= 2 * REALM_REACH_LY) return [];
        return [
          { index: other, distance, nx: dx / distance, ny: dy / distance },
        ];
      });
  };
}

/**
 * The land of one system: what is nearer to it than to any neighbour, cut off
 * by a circle. Both systems beside an edge work out the same ends for it, so
 * the outlines of their land meet.
 */
function landOf(
  { position }: IStarmapDisplaySystem,
  neighbours: readonly INeighbour[],
): readonly ICorner[] {
  const reach = REALM_REACH_LY;
  const wide = reach * 2;
  // Around the system, so its own place is 0, 0 until the end.
  let cell: readonly ICorner[] = [
    { x: -wide, y: -wide, beyond: NOBODY },
    { x: wide, y: -wide, beyond: NOBODY },
    { x: wide, y: wide, beyond: NOBODY },
    { x: -wide, y: wide, beyond: NOBODY },
  ];
  for (const { index, distance, nx, ny } of neighbours) {
    cell = cut(cell, nx, ny, distance / 2, index);
  }

  const byIndex = new Map(neighbours.map((near) => [near.index, near]));
  /** The parts of the straight edges inside the circle. */
  const sides = cell.flatMap((from, at) => {
    const near = byIndex.get(from.beyond);
    if (!near) return [];
    const to = cell[(at + 1) % cell.length];
    const { distance, nx, ny } = near;
    const half = Math.sqrt(reach ** 2 - (distance / 2) ** 2);
    const start = Math.max(-half, from.y * nx - from.x * ny);
    const end = Math.min(half, to.y * nx - to.x * ny);
    if (start >= end) return [];
    const pointAt = (along: number) => ({
      x: (nx * distance) / 2 - ny * along,
      y: (ny * distance) / 2 + nx * along,
    });
    return [
      {
        from: pointAt(start),
        to: pointAt(end),
        startsAtCoast: start === -half,
        beyond: from.beyond,
      },
    ];
  });

  const land: ICorner[] = [];
  /** Corners along the circle, after `from` and before `to`. */
  const addCoast = (from: number, to: number): void => {
    const steps = Math.ceil((to - from) / COAST_STEP);
    for (let step = 1; step < steps; step++) {
      const angle = from + ((to - from) * step) / steps;
      land.push({
        x: Math.cos(angle) * reach,
        y: Math.sin(angle) * reach,
        beyond: NOBODY,
      });
    }
  };
  if (sides.length === 0) {
    land.push({ x: reach, y: 0, beyond: NOBODY });
    addCoast(0, 2 * Math.PI);
  }
  sides.forEach(({ from, beyond, to }, at) => {
    land.push({ ...from, beyond });
    const next = sides[(at + 1) % sides.length];
    if (!next.startsAtCoast) return;
    const start = Math.atan2(to.y, to.x);
    const end = Math.atan2(next.from.y, next.from.x);
    land.push({ ...to, beyond: NOBODY });
    addCoast(start, end > start ? end : end + 2 * Math.PI);
  });
  return land.map(({ x, y, beyond }) => ({
    x: x + position.x,
    y: y + position.y,
    beyond,
  }));
}

/** Gives corners that are the same but for rounding one number. */
function createCorners(): {
  readonly at: readonly (readonly [number, number])[];
  readonly numberOf: (x: number, y: number) => number;
} {
  const at: [number, number][] = [];
  const squares = new Map<number, number>();
  const squareOf = (value: number): number =>
    Math.round(value / SAME_CORNER_LY);
  return {
    at,
    numberOf(x, y) {
      const column = squareOf(x);
      const row = squareOf(y);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const known = squares.get(squareKey(column + dx, row + dy));
          if (known !== undefined) return known;
        }
      }
      const corner = at.push([x, y]) - 1;
      squares.set(squareKey(column, row), corner);
      return corner;
    },
  };
}

function loopOf(points: readonly number[]): IRealmLoop {
  const count = points.length / 2;
  const xs = points.filter((_, index) => index % 2 === 0);
  const ys = points.filter((_, index) => index % 2 === 1);
  /** The way into the realm from the edge that starts at `corner`. */
  const normal = (corner: number): readonly [number, number] => {
    const next = (corner + 1) % count;
    const dx = xs[next] - xs[corner];
    const dy = ys[next] - ys[corner];
    const length = Math.hypot(dx, dy) || 1;
    return [-dy / length, dx / length];
  };
  const inward = xs.flatMap((_, corner) => {
    const [ax, ay] = normal((corner + count - 1) % count);
    const [bx, by] = normal(corner);
    // A sharp corner would move far; it moves twice as far at most.
    const scale = 1 / Math.max(0.5, 1 + ax * bx + ay * by);
    return [(ax + bx) * scale, (ay + by) * scale];
  });
  return {
    points,
    inward,
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

/** Twice the area inside `points`; negative around a hole. */
function signedArea(points: readonly number[]): number {
  let sum = 0;
  for (let at = 0; at < points.length; at += 2) {
    const next = (at + 2) % points.length;
    sum += points[at] * points[next + 1] - points[next] * points[at + 1];
  }
  return sum;
}

/** Joins the edges around a realm into closed outlines. */
function joinEdges(
  edges: readonly IEdge[],
  corners: readonly (readonly [number, number])[],
): readonly IRealmLoop[] {
  const starting = new Map<number, IEdge[]>();
  for (const edge of edges) {
    const same = starting.get(edge.from);
    if (same) same.push(edge);
    else starting.set(edge.from, [edge]);
  }
  const loops: IRealmLoop[] = [];
  for (const first of edges) {
    const points: number[] = [];
    let isCoast = true;
    let from = first.from;
    for (
      let edge = starting.get(from)?.pop();
      edge;
      edge = from === first.from ? undefined : starting.get(from)?.pop()
    ) {
      points.push(...corners[edge.from]);
      isCoast &&= edge.isCoast;
      from = edge.to;
    }
    if (points.length < 6) continue;
    const area = signedArea(points) / 2;
    if (area < 0 && isCoast && -area < SMALL_GAP_LY2) continue;
    loops.push(loopOf(points));
  }
  return loops;
}

/** `land` in diagonal stripes, which run on from one system to the next. */
function addStripes(
  land: readonly ICorner[],
  stripes: readonly IRealmLoop[][],
): void {
  const side = Math.SQRT1_2;
  const along = land.map(({ x, y }) => (x + y) * side);
  const last = Math.floor(Math.max(...along) / STRIPE_LY);
  for (
    let stripe = Math.floor(Math.min(...along) / STRIPE_LY);
    stripe <= last;
    stripe++
  ) {
    const upper = cut(land, side, side, (stripe + 1) * STRIPE_LY, NOBODY);
    const piece = cut(upper, -side, -side, -stripe * STRIPE_LY, NOBODY);
    if (piece.length < 3) continue;
    const { length } = stripes;
    stripes[((stripe % length) + length) % length].push(
      loopOf(piece.flatMap(({ x, y }) => [x, y])),
    );
  }
}

function buildRealms(
  inhabited: readonly IStarmapDisplaySystem[],
): readonly IRealm[] {
  // Of several systems at one place the last has the land.
  const systems = [
    ...new Map(
      inhabited.map((system) => [
        `${system.position.x},${system.position.y}`,
        system,
      ]),
    ).values(),
  ];
  const neighboursOf = neighboursIn(systems);
  const corners = createCorners();
  const realms = new Map<
    string,
    { colors: readonly string[]; edges: IEdge[]; stripes: IRealmLoop[][] }
  >();
  systems.forEach((system, index) => {
    let realm = realms.get(system.faction);
    if (!realm) {
      const colors = ownerColors(system);
      const stripes =
        colors.length > 1 ? colors.map((): IRealmLoop[] => []) : [];
      realm = { colors, edges: [], stripes };
      realms.set(system.faction, realm);
    }
    const land = landOf(system, neighboursOf(index));
    if (realm.stripes.length > 0) addStripes(land, realm.stripes);
    const numbers = land.map(({ x, y }) => corners.numberOf(x, y));
    land.forEach(({ beyond }, corner) => {
      const from = numbers[corner];
      const to = numbers[(corner + 1) % land.length];
      const isInside =
        beyond !== NOBODY && systems[beyond].faction === system.faction;
      if (from === to || isInside) return;
      realm.edges.push({ from, to, isCoast: beyond === NOBODY });
    });
  });
  return [...realms.values()].map(({ colors, edges, stripes }) => ({
    colors,
    loops: joinEdges(edges, corners.at),
    stripes,
  }));
}
