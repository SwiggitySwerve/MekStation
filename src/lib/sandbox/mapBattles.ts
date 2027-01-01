import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
/**
 * The computer fights one generated map many times with the same forces, which
 * change ends halfway, and counts which end won. Every battle is made as the
 * sandbox makes its own: the same units, ground and starts.
 */
import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import {
  loadSandboxUnits,
  sandboxGameUnits,
  sandboxGround,
} from '@/engine/sandboxBattle';
import {
  playRunsHere,
  type IQuickResolveBattleConfig,
  type QuickResolveRunPlayer,
} from '@/simulation/QuickResolveService';
import { GameSide } from '@/types/gameplay';
import { AI_FINISHES_CRIPPLED } from '@/utils/gameplay/aiFinishesCrippledId';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';

/** A battle that no side has won by then is decided on what is left. */
const TURN_LIMIT = 30;

/** The two forces and the one choice of the setup that changes their play. */
export type IBattleForces = Pick<
  ISandboxSetup,
  'player' | 'opponent' | 'finishCrippled'
>;

/** What came of the battles on one map. */
export interface IMapBattles {
  readonly recipe: string;
  /** Battles fought: fewer than asked for when cancelled. */
  readonly battles: number;
  /** Wins of the side that started at this end, whoever it was. */
  readonly northWins: number;
  readonly southWins: number;
  readonly draws: number;
  /** Battles that stopped with an error; none of the other counts holds them. */
  readonly stopped: number;
  readonly medianTurns: number;
  /** Wins of the `player` and `opponent` forces, from either end. */
  readonly yourWins: number;
  readonly enemyWins: number;
}

/** One half: the forces at their ends, as the engine takes them. */
async function battleOf(
  recipe: IBattlefieldRecipe,
  south: IBattleForces['player'],
  north: IBattleForces['player'],
  finishCrippled: boolean,
): Promise<IQuickResolveBattleConfig> {
  const gameUnits = sandboxGameUnits(south, north);
  const designs = await loadSandboxUnits(gameUnits);
  const designsOf = (side: GameSide) =>
    designs.filter((_, at) => gameUnits[at]!.side === side);
  const { radius, grid } = sandboxGround({ kind: 'generated', recipe });
  return {
    playerUnits: designsOf(GameSide.Player),
    opponentUnits: designsOf(GameSide.Opponent),
    gameUnits,
    engineConfig: {
      grid,
      mapRadius: radius,
      turnLimit: TURN_LIMIT,
      optionalRules: finishCrippled ? [AI_FINISHES_CRIPPLED] : [],
      preferOpenStarts: true,
    },
  };
}

const median = (sorted: readonly number[]): number =>
  sorted.length
    ? (sorted[(sorted.length - 1) >> 1]! + sorted[sorted.length >> 1]!) / 2
    : 0;

/**
 * Fights `battles` battles, half of them with `player` at the south end and
 * half at the north. The seed of battle number n is `seed + n`, so the same
 * request gives the same result wherever it is played. Cancelled, it gives
 * what was fought. Throws for an odd number and for a unit that cannot load.
 */
export async function fightMap(
  recipe: IBattlefieldRecipe,
  forces: IBattleForces,
  battles: number,
  {
    seed,
    signal,
    onProgress,
    playRuns = playRunsHere,
  }: {
    readonly seed: number;
    readonly signal?: AbortSignal;
    readonly onProgress?: (done: number) => void;
    readonly playRuns?: QuickResolveRunPlayer;
  },
): Promise<IMapBattles> {
  if (battles < 2 || battles % 2 !== 0)
    throw new Error('The number of battles must be even.');
  const half = battles / 2;
  const count = { north: 0, south: 0, draws: 0, stopped: 0, yours: 0 };
  let fought = 0;
  const turns: number[] = [];
  for (const swapped of [false, true]) {
    if (signal?.aborted) break;
    const { player, opponent } = forces;
    const battle = await battleOf(
      recipe,
      swapped ? opponent : player,
      swapped ? player : opponent,
      forces.finishCrippled !== false,
    );
    const baseSeed = seed + (swapped ? half : 0);
    for await (const { report } of playRuns({
      battle,
      baseSeed,
      runs: half,
      signal,
    })) {
      fought += 1;
      if (!report) count.stopped += 1;
      else {
        turns.push(report.turnCount);
        if (report.winner === 'draw') count.draws += 1;
        else {
          const south = report.winner === GameSide.Player;
          count[south ? 'south' : 'north'] += 1;
          if (south !== swapped) count.yours += 1;
        }
      }
      onProgress?.(fought);
    }
  }
  return {
    recipe: recipeText(recipe),
    battles: fought,
    northWins: count.north,
    southWins: count.south,
    draws: count.draws,
    stopped: count.stopped,
    medianTurns: median(turns.sort((a, b) => a - b)),
    yourWins: count.yours,
    enemyWins: count.north + count.south - count.yours,
  };
}
