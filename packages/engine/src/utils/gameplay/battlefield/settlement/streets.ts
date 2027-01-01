/**
 * A street plan on hexes. Two straight streets that cross or meet on hexes have
 * three road hexes side by side, so here every junction is a fork of three ways
 * a third of a circle apart, and a street bends a little at each. The forks make
 * a mesh of blocks whose sides may have any length: all sides of one family in
 * one line share theirs, so that every block closes.
 */
import { hexGap } from '../board';
import { pick, range } from '../draft';
import { isBetween } from './centre';
import { type RoadLevel, isRoad, layRoad, paveGround } from './roads';
import { type ISettlementWork, Use, around, isWater } from './site';

/** The three ways out of a fork: along `heading`, and a third of a circle on. */
export type Family = 0 | 1 | 2;

/** A mesh of streets, laid out from one fork. */
export interface IMesh {
  /** The hex of the first fork. */
  readonly from: number;
  /** Its first way out, as a place in AXIAL_DIRECTION_DELTAS. */
  readonly heading: number;
  /** Length of the sides of a family in a line, 1 or more. */
  readonly long: (family: Family, line: number) => number;
}

/** One side of a block, from fork to fork. */
export interface IPiece {
  readonly family: Family;
  /**
   * The fork of the first sort it belongs to. Pieces of the first two families
   * with the same `j` make one street, those of the first and third with the
   * same `i` another, across it.
   */
  readonly i: number;
  readonly j: number;
  /** Its hexes, both forks included. */
  readonly path: readonly number[];
  /** It crosses water. */
  readonly wet: boolean;
}

export interface IStreetRules {
  /** Whether a street may lie on a hex. */
  readonly may: (i: number) => boolean;
  /** Most hexes of water one piece may cross; 0 for none. */
  readonly span: number;
}

/** Hexes of a path that touch a road laid before without being part of it. */
const besideRoad = (work: ISettlementWork, path: readonly number[]) =>
  path.filter(
    (i) =>
      !isRoad(work, i) &&
      work.draft.board.near[i]!.some((n) => isRoad(work, n)),
  );

/**
 * Whether a street can run along a path: on hexes that may have one, with
 * climbs of a level at most, over water only in one stretch with dry ends, and
 * over an older road only across it, never beside it.
 */
function canRun(
  work: ISettlementWork,
  path: readonly number[],
  { may, span }: IStreetRules,
): boolean {
  const { level, ridge } = work.draft;
  if (
    path.some(
      (i, k) =>
        i < 0 ||
        !may(i) ||
        ridge?.crest.has(i) ||
        (work.use[i] !== Use.Free && !isRoad(work, i)) ||
        (k > 0 && Math.abs(level[i]! - level[path[k - 1]!]!) > 1),
    )
  )
    return false;
  const wet = path.flatMap((i, k) => (isWater(work, i) ? [k] : []));
  if (wet.length > 0) {
    const whole = wet.at(-1)! - wet[0]! + 1 === wet.length;
    if (wet.length > span || !whole) return false;
    if (wet[0] === 0 || wet.at(-1) === path.length - 1) return false;
  }
  const old = path.filter((i) => isRoad(work, i)).length;
  return besideRoad(work, path).length <= 2 * old && old <= 1;
}

/**
 * The pieces of a mesh that can be reached from its first fork over pieces that
 * a street can run along, nearest first.
 */
export function meshPieces(
  work: ISettlementWork,
  mesh: IMesh,
  rules: IStreetRules,
): IPiece[] {
  const { beside } = work.draft.board;
  const pieces: IPiece[] = [];
  /** A fork of the first sort, or with `back` of the second, facing it. */
  interface IFork {
    readonly at: number;
    readonly i: number;
    readonly j: number;
    readonly back: boolean;
  }
  const nameOf = ({ i, j, back }: Omit<IFork, 'at'>) => `${i} ${j} ${back}`;
  const first: IFork = { at: mesh.from, i: 0, j: 0, back: false };
  const forks = [first];
  const seen = new Set([nameOf(first)]);
  const laid = new Set<string>();
  for (const { at, i, j, back } of forks)
    for (const family of [0, 1, 2] as const) {
      // The fork of the first sort at one end of the piece.
      const [fi, fj] = back
        ? [i + (family === 1 ? 1 : 0), j + (family === 2 ? 1 : 0)]
        : [i, j];
      const name = `${family} ${fi} ${fj}`;
      if (laid.has(name)) continue;
      laid.add(name);
      const line = family === 0 ? fi + fj : family === 1 ? fi : fj;
      const way = (mesh.heading + family * 2 + (back ? 3 : 0)) % 6;
      const path = [at];
      for (let k = mesh.long(family, line); k > 0; k--) {
        const last = path.at(-1)!;
        path.push(last < 0 ? -1 : beside[last * 6 + way]!);
      }
      if (!canRun(work, path, rules)) continue;
      const wet = path.some((x) => isWater(work, x));
      pieces.push({ family, i: fi, j: fj, path, wet });
      const other = back
        ? { i: fi, j: fj, back: false }
        : {
            i: fi - (family === 1 ? 1 : 0),
            j: fj - (family === 2 ? 1 : 0),
            back: true,
          };
      if (seen.has(nameOf(other))) continue;
      seen.add(nameOf(other));
      forks.push({ at: path.at(-1)!, ...other });
    }
  return pieces;
}

/**
 * The hexes inside the block between the second and third way out of the first
 * fork. One off the board is -1.
 */
export function firstBlock(
  { draft: { board } }: ISettlementWork,
  { from, heading, long }: IMesh,
): number[] {
  const [a, b, c] = [long(0, -1), long(1, 0), long(2, 0)];
  const step = (i: number, way: number) =>
    i < 0 ? -1 : board.beside[i * 6 + (way % 6)]!;
  const inside: number[] = [];
  for (let x = 1; x < a + b; x++)
    for (let y = 1; y < a + c; y++) {
      if (y - x >= c || x - y >= b) continue;
      let at = from;
      for (let k = 0; k < Math.min(x, y); k++) at = step(at, heading + 3);
      for (let k = y; k < x; k++) at = step(at, heading + 2);
      for (let k = x; k < y; k++) at = step(at, heading + 4);
      inside.push(at);
    }
  return inside;
}

/** A straight way over water: the dry hex it starts on, its heading and width. */
export interface ICrossing {
  readonly bank: number;
  /** A place in AXIAL_DIRECTION_DELTAS. */
  readonly way: number;
  /** Hexes of water. */
  readonly wide: number;
}

/**
 * One of the narrowest straight ways over water from within three hexes of a
 * hex, at most `span` wide and with its far end between the start rows.
 */
export function narrowest(
  work: ISettlementWork,
  centre: number,
  span: number,
): ICrossing | undefined {
  const { board } = work.draft;
  const spans = around(work, centre, 3).flatMap((bank) =>
    isWater(work, bank)
      ? []
      : range(6).flatMap((way) => {
          let over = board.beside[bank * 6 + way]!;
          let wide = 0;
          while (over >= 0 && isWater(work, over) && wide <= span) {
            over = board.beside[over * 6 + way]!;
            wide++;
          }
          const fits =
            over >= 0 && wide > 0 && wide <= span && isBetween(work, over, 2);
          return fits ? [{ bank, way, wide }] : [];
        }),
  );
  if (spans.length === 0) return undefined;
  const least = Math.min(...spans.map(({ wide }) => wide));
  return pick(
    work.random,
    spans.filter(({ wide }) => wide === least),
  );
}

/** The streets of some pieces: each hex with those it leads to. */
export type Streets = Map<number, Set<number>>;

/**
 * The streets that can be reached from a hex along these pieces. A dead end is
 * cut back to the first hex that `leads` somewhere.
 */
export function streetsOf(
  pieces: readonly IPiece[],
  from: number,
  leads: (i: number) => boolean,
): Streets {
  const all: Streets = new Map();
  const link = (x: number, y: number) =>
    all.set(x, (all.get(x) ?? new Set()).add(y));
  for (const { path } of pieces)
    path.slice(1).forEach((i, k) => {
      link(path[k]!, i);
      link(i, path[k]!);
    });
  const reached = new Set(all.has(from) ? [from] : []);
  for (const i of reached) for (const n of all.get(i)!) reached.add(n);
  const streets: Streets = new Map(
    Array.from(all).filter(([i]) => reached.has(i)),
  );
  const ends = Array.from(streets.keys());
  for (const i of ends) {
    const ways = streets.get(i);
    if (!ways || ways.size > 1 || leads(i)) continue;
    streets.delete(i);
    for (const n of ways) {
      streets.get(n)?.delete(i);
      ends.push(n);
    }
  }
  return streets;
}

/**
 * Lays streets, with bridges over water, and notes their steps for `grade`.
 * Where they meet an older road the hex beside it is paved ground, for a road
 * there would make three road hexes side by side.
 */
export function layStreets(
  work: ISettlementWork,
  streets: Streets,
  level: RoadLevel,
): void {
  paveGround(
    work,
    besideRoad(work, Array.from(streets.keys())).filter(
      (i) => !isWater(work, i),
    ),
  );
  for (const [i, ways] of streets)
    for (const n of ways) if (i < n) layRoad(work, [i, n], level);
}

/** The street hex nearest to a hex, where the roads out of a place start. */
export const nearestStreet = (
  { draft: { board } }: ISettlementWork,
  streets: Streets,
  middle: number,
): number =>
  Array.from(streets.keys()).reduce((best, i) =>
    hexGap(board, i, middle) < hexGap(board, best, middle) ? i : best,
  );
