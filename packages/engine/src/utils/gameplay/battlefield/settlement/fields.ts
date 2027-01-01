/**
 * Fields around a settlement: crops, fallow ground and orchards in blocks whose
 * edges follow one direction, or round ones where it is dry. A crop costs no
 * movement and blocks sight only from the sixth hex on, so it is open ground to
 * drive on and no wall; light woods keep wheels out and stay off their ways.
 */
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { type IBattlefieldBoard, hexGap } from '../board';
import { type IBuiltFeature, grows, parts, pick, range } from '../draft';
import { GARDEN } from './houses';
import { pocketsOf } from './pockets';
import {
  type ISettlementWork,
  Use,
  around,
  lot,
  near,
  rowsOff,
  strip,
} from './site';

/** Where fields lie and how large they are. */
export interface IFields {
  /** Hexes a field may cover, of those that are free and off the start rows. */
  readonly may: (i: number) => boolean;
  /** Share of the blocks that bear a crop. */
  readonly share: number;
  /** Shares of the blocks that lie fallow and that are orchards. */
  readonly fallow: number;
  readonly orchards: number;
  /** Hexes across a strip of fields and along one field in it, drawn for each. */
  readonly wide: readonly number[];
  readonly long: readonly number[];
}

/** Fewest hexes of a field, and of a round one of 19. */
const LEAST = 8;
const LEAST_ROUND = 14;
/** Layouts drawn, of which the one with most ground in fields is taken. */
const PLANS = 8;
/** Usable hexes for each round field. */
const GROUND_PER_ROUND = 55;
/** Fewest steps between the middles of round fields of radius 2. */
const ROUND_PITCH = 6;
/** Share of a block under trees from which it stays a wood. */
const COPSE = 0.6;
/** Share of a boundary between two strips that has a hedge. */
const HEDGE = 0.45;

const CROP: readonly IBuiltFeature[] = [
  { type: TerrainType.PlantedField, level: 1 },
];

/** Whether fields are laid here: none on frozen ground, under a seal or without air. */
export const hasFields = ({ draft: { site } }: ISettlementWork): boolean =>
  !site.airless && (site.style === 'open' || site.style === 'dry');

/**
 * The largest piece of these hexes that hangs together over steps of a level at
 * most and lies on two neighbouring levels at most.
 */
function evenPart(
  { draft: { board, level } }: ISettlementWork,
  cells: readonly number[],
): number[] {
  let best: number[] = [];
  const levels = new Set(cells.map((i) => level[i]!));
  for (const low of Array.from(levels).toSorted((x, y) => x - y)) {
    const band = new Set(
      cells.filter((i) => level[i] === low || level[i] === low + 1),
    );
    for (const part of parts(board, (i) => band.has(i)))
      if (part.length > best.length) best = part;
  }
  return best;
}

/** Cuts from one end of the board to the other, each a drawn length and a gap on. */
function cuts(
  { random, draft: { board } }: ISettlementWork,
  lengths: readonly number[],
): number[] {
  const out = [-board.radius - 1 - random.nextInt(4)];
  while (out.at(-1)! <= board.radius)
    out.push(out.at(-1)! + pick(random, lengths) + 1);
  return out;
}

/** The three axes of a hex; lines of an equal value run along a row of hexes. */
const axesOf = (board: IBattlefieldBoard, i: number) =>
  [board.q[i]!, board.r[i]!, -board.q[i]! - board.r[i]!] as const;

/** Blocks for fields over the whole board, edges along one direction. */
interface IBlocks {
  /** The hexes of each block that can be a field. */
  readonly blocks: readonly (readonly number[])[];
  /** Hexes of all blocks together. */
  readonly size: number;
  /** The usable hexes between the blocks. */
  readonly between: readonly number[];
  /** The row of hexes one lies in, and the rows between two strips. */
  readonly row: (i: number) => number;
  readonly hedged: ReadonlySet<number>;
}

/** Draws strips along one axis of the hexes, each cut along another. */
function drawBlocks(
  work: ISettlementWork,
  { wide, long }: IFields,
  usable: (i: number) => boolean,
): IBlocks {
  const { random, draft } = work;
  const { board } = draft;
  const across = random.nextInt(3);
  const down = (across + 1 + random.nextInt(2)) % 3;
  const strips = cuts(work, wide);
  const ends = strips.map(() => cuts(work, long));
  const hedged = new Set(strips);
  const row = (i: number) => axesOf(board, i)[across]!;
  const drawn = new Map<string, number[]>();
  const between: number[] = [];
  for (const i of range(board.count)) {
    if (!usable(i)) continue;
    const along = axesOf(board, i)[down]!;
    const strip = strips.findLastIndex((cut) => cut <= row(i));
    const end = ends[strip]!.findLastIndex((cut) => cut <= along);
    if (hedged.has(row(i)) || ends[strip]![end] === along) {
      between.push(i);
      continue;
    }
    const name = `${strip} ${end}`;
    drawn.set(name, [...(drawn.get(name) ?? []), i]);
  }
  const blocks = Array.from(drawn.values(), (block) =>
    evenPart(work, block),
  ).filter(
    (cells) =>
      cells.length >= LEAST &&
      cells.filter((i) => draft.woods[i]! > 0).length <= cells.length * COPSE,
  );
  const size = blocks.reduce((sum, cells) => sum + cells.length, 0);
  return { blocks, size, between, row, hedged };
}

/**
 * Lays round fields, as a turning arm waters them, in drawn places where nearly
 * a whole circle is free: one for so many hexes of usable ground.
 */
function layRound(
  work: ISettlementWork,
  { share }: IFields,
  usable: (i: number) => boolean,
): void {
  const { random, use, draft } = work;
  const { board } = draft;
  const ground = range(board.count).filter(usable);
  const most = Math.round((share * ground.length) / GROUND_PER_ROUND);
  const middles: number[] = [];
  const places = ground
    .map((i) => ({ i, at: random.next() }))
    .toSorted((x, y) => x.at - y.at);
  for (const { i: at } of places) {
    if (middles.length >= most) break;
    if (middles.some((m) => hexGap(board, m, at) < ROUND_PITCH)) continue;
    const cells = evenPart(work, around(work, at, 2).filter(usable));
    if (cells.length < LEAST_ROUND) continue;
    middles.push(at);
    for (const i of cells) {
      use[i] = Use.Field;
      strip(work, i);
      draft.built.set(i, CROP);
    }
  }
}

/**
 * Lays the fields of a place on free, dry ground, last of all that is built.
 * No field lies on a start row, in the bed of a dry river, on two banks or over
 * more than one step of ground. Trees are planted only where wheels do not need
 * the ground: off the lanes and three rows from a start row.
 */
export function layFields(work: ISettlementWork, fields: IFields): void {
  if (!hasFields(work)) return;
  const { random, use, draft } = work;
  const { board, site, built, bed } = draft;
  // Trees and rough ground beside a building stay: a field there could open a
  // pocket for vehicles between the two.
  const keepsWild = (i: number) =>
    (draft.woods[i]! > 0 || draft.ground[i] !== undefined) &&
    near(work, i, (n) => use[n] === Use.Building || use[n] === Use.Tank);
  const usable = (i: number) =>
    lot(work, i) && !built.has(i) && !bed[i] && !keepsWild(i) && fields.may(i);
  if (site.style === 'dry') return layRound(work, fields, usable);

  const lanes = new Set(draft.lanes.flat());
  const mayPlant = (i: number) =>
    grows(site) && !lanes.has(i) && rowsOff(work, i) > 2;
  const clear = (i: number) => {
    built.delete(i);
    strip(work, i);
  };

  const { blocks, between, hedged, row } = Array.from({ length: PLANS }, () =>
    drawBlocks(work, fields, usable),
  ).reduce((best, plan) => (plan.size > best.size ? plan : best));
  // Shares of all blocks and no draw for each, so that no map goes without.
  const { share, fallow, orchards } = fields;
  const plantings: number[][] = [];
  const shuffled = blocks
    .map((cells) => ({ cells, at: random.next() }))
    .toSorted((x, y) => x.at - y.at);
  for (const [rank, { cells }] of shuffled.entries()) {
    const part = rank / blocks.length;
    if (part >= share + fallow + orchards) break;
    const orchard = part >= share + fallow;
    if (orchard && !grows(site)) continue;
    for (const i of cells) {
      use[i] = Use.Field;
      clear(i);
      if (part < share) built.set(i, CROP);
    }
    if (orchard)
      plantings.push(cells.filter((i) => row(i) % 2 === 0 && mayPlant(i)));
  }
  // A hedge runs along the strips only, so that every field is open at its ends.
  for (const i of between) {
    const beside = board.near[i]!.filter((n) => use[n] === Use.Field);
    if (beside.length < 2) continue;
    clear(i);
    if (
      hedged.has(row(i)) &&
      beside.length > 2 &&
      mayPlant(i) &&
      random.next() < HEDGE
    )
      plantings.push([i]);
  }
  // Trees come last, on the finished ground, and only where vehicles that start
  // here still get away.
  const pockets = pocketsOf(work);
  for (const trees of plantings)
    if (pockets.close(trees, 'trees'))
      for (const i of trees) built.set(i, GARDEN);
}
