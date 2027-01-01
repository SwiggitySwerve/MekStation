/**
 * What the builders of a settlement share: what each hex is used for, and small
 * questions about a hex.
 */
import type { SeededRandom } from '@/simulation/core/SeededRandom';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexesInRange } from '@/utils/gameplay/hexMath';

import { coordOf } from '../board';
import { type IBattlefieldDraft, DRY, isStart, range } from '../draft';

/** What a hex is used for, so that later builders leave it alone. */
export enum Use {
  Free,
  Road,
  Bridge,
  Building,
  Paved,
  Field,
  Tank,
  Yard,
  Rail,
  Kept,
}

/** Uses of a hex that leave a way through it. */
const WAYS: ReadonlySet<Use> = new Set([Use.Road, Use.Bridge, Use.Paved]);

/** What the builders of a settlement share. The ground itself stays in the draft. */
export interface ISettlementWork {
  readonly draft: IBattlefieldDraft;
  /** Its own stream, so that a change to houses never moves a river. */
  readonly random: SeededRandom;
  /** What each hex is used for. */
  readonly use: Uint8Array;
  /** Neighbouring road hexes that must stay within one level. */
  readonly links: [number, number][];
  centre: number;
  /** Hexes from the centre that belong to the place. */
  readonly reach: number;
}

/** Nothing built yet on a draft; whoever builds sets the centre and reach. */
export const newWork = (
  draft: IBattlefieldDraft,
  random: SeededRandom,
): ISettlementWork => ({
  draft,
  random,
  use: new Uint8Array(draft.board.count).fill(Use.Free),
  links: [],
  centre: draft.board.at(0, 0),
  reach: 0,
});

/** Whether a hex has water, fords included. */
export const isWater = ({ draft }: ISettlementWork, i: number): boolean =>
  draft.depth[i] !== DRY;

/** Whether any neighbour of a hex passes. */
export const near = (
  { draft }: ISettlementWork,
  i: number,
  test: (j: number) => boolean,
): boolean => draft.board.near[i]!.some(test);

/** The hexes of the board up to `reach` steps from a hex, itself included. */
export const around = (
  { draft: { board } }: ISettlementWork,
  i: number,
  reach: number,
): number[] =>
  hexesInRange(coordOf(board, i), reach)
    .map(({ q, r }) => board.at(q, r))
    .filter((j) => j >= 0);

/** Dry, unused ground that may be built on. */
export const free = (work: ISettlementWork, i: number): boolean =>
  i >= 0 &&
  work.use[i] === Use.Free &&
  !isWater(work, i) &&
  work.draft.ground[i] !== TerrainType.Swamp;

/** A free hex off the start rows. */
export const lot = (work: ISettlementWork, i: number): boolean =>
  free(work, i) && !isStart(work.draft.board, i);

/** The roads, bridges and squares on a draft; not its fords. */
export const waysOf = ({ use, draft }: ISettlementWork): readonly number[] =>
  Array.from(draft.built.keys()).filter((i) => WAYS.has(use[i]!));

/**
 * The houses, tanks and yards of a settlement. Its crops and gardens are none:
 * they make way for field works as wild trees do.
 */
export const lotsOf = ({ use }: ISettlementWork): ReadonlySet<number> =>
  new Set(
    range(use.length).filter(
      (i) => use[i] !== Use.Free && use[i] !== Use.Field && !WAYS.has(use[i]!),
    ),
  );

/** Rows from a hex to the nearer start row. */
export const rowsOff = (
  { draft: { board } }: ISettlementWork,
  i: number,
): number =>
  Math.min(
    Math.abs(board.r[i]! - board.rows.north),
    Math.abs(board.r[i]! - board.rows.south),
  );

/** Takes the trees and the ground cover off a hex. */
export function strip({ draft }: ISettlementWork, i: number): void {
  draft.woods[i] = 0;
  draft.ground[i] = undefined;
  draft.groundLevel[i] = 1;
}
