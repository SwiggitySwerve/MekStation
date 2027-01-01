/** Which pieces of the line become ramparts: banks high enough for a 'Mech. */
import type { SeededRandom } from '@/simulation/core/SeededRandom';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';

import { coordOf, hexGap } from './board';
import { hexesOf, range } from './draft';
import { type IFront, type ILine, isWet, mayBuild } from './worksLine';

/** Hexes of one rampart. */
const SHORTEST = 2;
const LONGEST = 4;
/** Rows a rampart lies in at most. */
const ROWS = 2;
/** Two ramparts stand this far apart, or face each other over a gap. */
const APART = 3;
const OVER_GAP = 2;
/** A 'Mech behind a rampart saw at least this part of what lies ahead before. */
const VIEW = 0.5;
/** How far a ford or bridge ahead is watched, in rows. */
const TO_WATER = 7;

/** What makes a place worth a rampart; one without any of them gets none. */
const WORTH = { gate: 1, crossing: 0.9, low: 0.7 } as const;

/** What each place for a 'Mech behind it adds, so that a longer one is better. */
const ROOM = 0.35;
/** What a step towards the enemy and a hex on the edge of the map cost. */
const ASKEW = 0.5;
const EDGE = 0.5;
/** The most that chance adds. */
const CHANCE = 0.3;

/** A piece of the line that can be raised, and how good a place it is. */
interface IPiece {
  readonly hexes: readonly number[];
  readonly gate: boolean;
  readonly score: number;
}

/**
 * Whether the piece can be raised by a level and be of use: every hex of it then
 * stands one level above ground behind it, no step beside it is more than a
 * level, and no water is beside it. Ground that is higher in front, or lower
 * behind, shelters a 'Mech as it is and gets no bank.
 */
export function canRaise(
  { draft, ahead, behind }: IFront,
  piece: readonly number[],
): boolean {
  const { board, level } = draft;
  const on = (i: number) => piece.includes(i);
  const top = (i: number) => level[i]! + (on(i) ? 1 : 0);
  return piece.every(
    (i) =>
      behind(i).some((j) => !on(j) && level[j] === level[i]) &&
      ahead(i, 1).every((j) => level[j]! <= level[i]!) &&
      board.near[i]!.every(
        (n) => !isWet(draft, n) && Math.abs(top(n) - top(i)) <= 1,
      ),
  );
}

/**
 * Says for a hex what part of the ground 3 to 9 rows ahead a 'Mech there sees,
 * measured once for each hex asked for.
 */
export function viewsOf({ draft, ahead }: IFront): (i: number) => number {
  const { board } = draft;
  const grid = createGridFromHexTerrain(board.radius, hexesOf(draft));
  const views = new Map<number, number>();
  return (i) => {
    const known = views.get(i);
    if (known !== undefined) return known;
    const targets = [3, 5, 7, 9].flatMap((rows) => ahead(i, rows));
    const view =
      targets.filter(
        (j) => calculateLOS(coordOf(board, i), coordOf(board, j), grid).hasLOS,
      ).length / Math.max(1, targets.length);
    views.set(i, view);
    return view;
  };
}

/**
 * Up to `most` of these pieces with the best sum of scores, each `clear` of the
 * one before it. They come in the order of the line, which never doubles back.
 */
function bestRow(
  pieces: readonly IPiece[],
  most: number,
  clear: (a: IPiece, b: IPiece) => boolean,
): readonly (readonly number[])[] {
  interface IRow {
    readonly pieces: readonly IPiece[];
    readonly sum: number;
  }
  const better = (a: IRow, b: IRow) => (b.sum > a.sum ? b : a);
  const none: IRow = { pieces: [], sum: 0 };
  let best = none;
  // The best row that ends with each piece: of one piece, then of two and so on.
  let ending = pieces.map(() => none);
  for (let count = 1; count <= most; count++) {
    const shorter = ending;
    ending = pieces.map((piece, at) => {
      const before = pieces
        .slice(0, at)
        .map((other, k) => (clear(other, piece) ? shorter[k]! : none))
        .reduce(better, none);
      return {
        pieces: [...before.pieces, piece],
        sum: before.sum + piece.score,
      };
    });
    best = ending.reduce(better, best);
  }
  return best.pieces.map(({ hexes }) => hexes);
}

/**
 * Up to `most` pieces of the line: within two hexes of a lane or road, before a
 * ford or bridge, or across the low ground between two rises, and where 'Mechs
 * behind them see most of the ground ahead.
 */
export function placeRamparts(
  front: IFront,
  { way, gaps }: ILine,
  most: number,
  viewFrom: (i: number) => number,
  random: SeededRandom,
): readonly (readonly number[])[] {
  const { draft, out, ahead, behind, kept } = front;
  const { board, level, fords, built } = draft;
  const crossing = (i: number) =>
    fords.has(i) ||
    !!built.get(i)?.some(({ type }) => type === TerrainType.Bridge);

  /** The place of way[from] to way[to], or nothing where no rampart belongs. */
  const pieceOf = (from: number, to: number): IPiece | undefined => {
    const hexes = way.slice(from, to + 1);
    if (!hexes.every((i) => mayBuild(front, i) && !gaps.includes(i))) return;
    if (!canRaise(front, hexes)) return;
    // It faces the enemy: a column towards them shelters nobody.
    const rows = new Set(hexes.map(out)).size;
    if (rows > ROWS) return;
    const places = Array.from(new Set(hexes.flatMap(behind))).filter(
      (i) => !hexes.includes(i) && !isWet(draft, i) && !built.has(i),
    );
    const good = places.filter((i) => viewFrom(i) >= VIEW);
    if (good.length === 0) return;
    const gate = hexes.some((i) =>
      board.near[i]!.some(
        (n) => kept.has(n) || board.near[n]!.some((far) => kept.has(far)),
      ),
    );
    const before = range(TO_WATER).some((rows) =>
      hexes.some((i) => ahead(i, rows + 1).some(crossing)),
    );
    const rises = [
      way.slice(Math.max(0, from - 3), from),
      way.slice(to + 1, to + 4),
    ];
    const low = rises.every((side) =>
      side.some((i) => level[i]! > level[hexes[0]!]!),
    );
    const reasons =
      (gate ? WORTH.gate : 0) +
      (before ? WORTH.crossing : 0) +
      (low ? WORTH.low : 0);
    if (reasons === 0) return;
    const view = good.reduce((sum, i) => sum + viewFrom(i), 0) / places.length;
    const score =
      reasons +
      view +
      good.length * ROOM -
      (rows - 1) * ASKEW -
      hexes.filter((i) => board.onEdge[i]).length * EDGE;
    return { hexes, gate, score };
  };

  const pieces: IPiece[] = [];
  for (let from = 0; from < way.length; from++)
    for (let to = from + SHORTEST - 1; to < from + LONGEST; to++) {
      if (to >= way.length) break;
      const piece = pieceOf(from, to);
      if (piece)
        pieces.push({ ...piece, score: piece.score + random.next() * CHANCE });
    }
  return bestRow(pieces, most, (a, b) => {
    const apart = a.gate && b.gate ? OVER_GAP : APART;
    return a.hexes.every((i) =>
      b.hexes.every((j) => hexGap(board, i, j) >= apart),
    );
  });
}
