/**
 * The map while it is being made: an empty draft, small tools for filling it,
 * and the hexes it amounts to.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';
import type { IFieldWorks, IStartRows } from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import {
  type IHexTerrain,
  type ITerrainFeature,
  TerrainType,
} from '@/types/gameplay/TerrainTypes';

import { type IBattlefieldBoard, boardOf, coordOf } from './board';

/** Depth of a hex without water. 0 is a ford. */
export const DRY = -1;

/** A map while it is being made: one entry for each hex of the board. */
export interface IBattlefieldDraft {
  readonly board: IBattlefieldBoard;
  readonly random: SeededRandom;
  readonly site: ISiteProfile;
  /** Ground before it is rounded to levels. */
  readonly height: Float64Array;
  /** Most levels a hex may stand above a neighbour. */
  readonly limit: Int16Array;
  readonly level: Int16Array;
  /** DRY, or 0 to 4. */
  readonly depth: Int16Array;
  readonly ice: Uint8Array;
  /** What lies there. Clear is laid by a shape to keep cover off a hex. */
  readonly ground: (TerrainType | undefined)[];
  /** 2 is deep snow, everything else 1. */
  readonly groundLevel: Uint8Array;
  /** 0 none, 1 light, 2 heavy. */
  readonly woods: Uint8Array;
  /** 1 in the bed of a dry river. */
  readonly bed: Uint8Array;
  /** Each from spring or edge to mouth or edge. The main one is first. */
  readonly rivers: number[][];
  readonly fords: Set<number>;
  /** Dry hexes in a lake, which get trees or rough. */
  readonly islands: Set<number>;
  /** Where trees are wanted before anywhere else. */
  readonly grove: Set<number>;
  /**
   * Ways opened for wheels: those a shape asks for, as the slides of craters,
   * then those between the start rows.
   */
  readonly lanes: number[][];
  /** Set by shapes with a wall that lanes and roads have to go round. */
  ridge?: IRidge;
  /** Set by the canyon only: the ground has cliffs that are to stay. */
  walls?: boolean;
  /**
   * Set by a mountain climb: how much less than elsewhere trees are wanted on a
   * hex, in place of what its level alone would say.
   */
  bare?: (i: number) => number;
  /** Set where field works were laid. */
  works?: IDraftWorks;
  /** Roads and buildings, laid after the ground is finished. */
  readonly built: Map<number, readonly IBuiltFeature[]>;
}

/** Field works by hex index, and the map as it was before them. */
export interface IDraftWorks extends ILaidWorks {
  readonly before: readonly IHexTerrain[];
}

/**
 * The hexes of field works by index, and every hex of the line they stand on.
 * `ramparts` are banks a level high, in pieces of 2 to 4 hexes.
 */
export type ILaidWorks = {
  readonly [part in keyof IFieldWorks | 'ramparts' | 'way']: readonly number[];
};

/** What is laid on a hex on top of the ground: road, bridge, building, fuel tank. */
export type IBuiltFeature = IHexTerrain['features'][number];

/** High ground that lanes and roads keep off, and what the shape says of it. */
export interface IRidge {
  /**
   * Whether it parts the two sides of the field, as a range does; a mountain
   * side stands on a flank and does not.
   */
  readonly across: boolean;
  /** Whether it ends short of one flank; that open end is among the passes. */
  readonly spur?: boolean;
  /** Hexes that no lane or road may enter, start or end on. */
  readonly crest: ReadonlySet<number>;
  /**
   * The only ground on which a walking 'Mech can cross a range. Empty on a
   * mountain side: nothing has to cross it.
   */
  readonly passes: ReadonlySet<number>;
  /**
   * Under the cliff of a range: at least three levels below the crest. Empty on
   * a mountain side.
   */
  readonly foot: readonly number[];
}

/**
 * Flat dry clear ground at level 0, with a step limit of one level, on the
 * usual start rows unless `rows` are given.
 */
export function newDraft(
  site: ISiteProfile,
  size: IBoardSize,
  random: SeededRandom,
  rows?: IStartRows,
): IBattlefieldDraft {
  const usual = boardOf(size);
  const board = rows ? { ...usual, rows } : usual;
  return {
    board,
    random,
    site,
    height: new Float64Array(board.count),
    limit: new Int16Array(board.count).fill(1),
    level: new Int16Array(board.count),
    depth: new Int16Array(board.count).fill(DRY),
    ice: new Uint8Array(board.count),
    ground: new Array<TerrainType | undefined>(board.count).fill(undefined),
    groundLevel: new Uint8Array(board.count).fill(1),
    woods: new Uint8Array(board.count),
    bed: new Uint8Array(board.count),
    rivers: [],
    fords: new Set(),
    islands: new Set(),
    grove: new Set(),
    lanes: [],
    built: new Map(),
  };
}

/** The ridge where it is a range between the two sides, else nothing. */
export const rangeOf = ({ ridge }: IBattlefieldDraft): IRidge | undefined =>
  ridge?.across ? ridge : undefined;

/** Whether trees grow on the site. */
export const grows = ({ airless, plants, vegetation }: ISiteProfile): boolean =>
  !airless && plants !== 'none' && vegetation > 0;

/** `x`, held between `low` and `high`. */
export const clamp = (x: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, x));

/** A number from `low` up to but not including `high`. One draw. */
export const between = (
  random: SeededRandom,
  low: number,
  high: number,
): number => low + random.next() * (high - low);

/** One entry of a list that is not empty. One draw. */
export const pick = <T>(random: SeededRandom, of: readonly T[]): T =>
  of[random.nextInt(of.length)]!;

/** Whether a hex is water, ice or the bed of a dry river. */
export const isWet = ({ depth, bed }: IBattlefieldDraft, i: number): boolean =>
  depth[i] !== DRY || bed[i] === 1;

/** 0 up to but not including `n`. */
export const range = (n: number): number[] =>
  Array.from({ length: n }, (_, i) => i);

/** The hexes with water, fords included. */
export const wetHexes = (draft: IBattlefieldDraft): number[] =>
  range(draft.board.count).filter((i) => draft.depth[i] !== DRY);

/** Connected groups of the hexes that `are`. */
export function parts(
  board: IBattlefieldBoard,
  are: (i: number) => boolean,
): number[][] {
  const seen = new Uint8Array(board.count);
  const out: number[][] = [];
  for (let i = 0; i < board.count; i++) {
    if (seen[i] || !are(i)) continue;
    seen[i] = 1;
    const part = [i];
    for (const at of part)
      for (const n of board.near[at]!)
        if (!seen[n] && are(n)) {
          seen[n] = 1;
          part.push(n);
        }
    out.push(part);
  }
  return out;
}

/** Whether the site's water lies under ice. */
export const isFrozen = ({ water }: ISiteProfile): boolean =>
  water.startsWith('frozen_');

/** Hexes of the two start rows that have water under ice. */
export const icedStarts = (draft: IBattlefieldDraft): number =>
  isFrozen(draft.site)
    ? wetHexes(draft).filter((i) => isStart(draft.board, i)).length
    : 0;

/**
 * A hex of a rectangle on a start row, behind one or on the two rows before
 * one. Its start rows are short, so water there should cross them and not run
 * along them. Never true on a hexagon.
 */
export const isNearEnd = (
  { size, rows, r }: IBattlefieldBoard,
  i: number,
): boolean =>
  size.halfWidth !== undefined &&
  (r[i]! <= rows.north + 2 || r[i]! >= rows.south - 2);

/** A hex of a start row: of both with `side` 0, else of the row at `side` 1 or -1. */
export const isStart = (
  board: IBattlefieldBoard,
  i: number,
  side = 0,
): boolean => {
  const { north, south } = board.rows;
  const r = board.r[i]!;
  if (side === 0) return r === north || r === south;
  return r === (side > 0 ? south : north);
};

/**
 * What lies on a hex. Water, with its ice, hides ground and trees. Built
 * features take the place of ground and trees, and stand after water and ice.
 */
function featuresOf(draft: IBattlefieldDraft, i: number): ITerrainFeature[] {
  const depth = draft.depth[i]!;
  const built = draft.built.get(i) ?? [];
  const out: ITerrainFeature[] = [];
  if (depth !== DRY) {
    out.push({ type: TerrainType.Water, level: depth });
    if (draft.ice[i]) out.push({ type: TerrainType.Ice, level: 1 });
  } else if (built.length === 0) {
    const ground = draft.ground[i];
    if (ground && ground !== TerrainType.Clear)
      out.push({ type: ground, level: draft.groundLevel[i]! });
    const woods = draft.woods[i]!;
    if (woods)
      out.push(
        draft.site.plants === 'jungle'
          ? { type: TerrainType.Jungle, level: woods }
          : {
              type:
                woods === 2 ? TerrainType.HeavyWoods : TerrainType.LightWoods,
              level: 1,
            },
      );
  }
  out.push(...built);
  return out.length > 0 ? out : [{ type: TerrainType.Clear, level: 0 }];
}

/** Every hex of the board as the engine reads it, in the order of the board. */
export const hexesOf = (draft: IBattlefieldDraft): IHexTerrain[] =>
  range(draft.board.count).map((i) => ({
    coordinate: coordOf(draft.board, i),
    elevation: draft.level[i]!,
    features: featuresOf(draft, i),
  }));
