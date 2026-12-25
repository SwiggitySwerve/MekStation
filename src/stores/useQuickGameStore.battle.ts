/**
 * What the Quick Game store needs only to start a battle: the engine, the unit
 * adapter and the battle's own store. They are larger than the setup screens,
 * so the start actions load this file on demand.
 */

import type { GameEngine } from '@/engine/GameEngine';

import { withBatteredForce } from '@/constants/scenario/modifiers/batteredForce';
import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import {
  createGridFromGeneratedMap,
  createMinimalGrid,
} from '@/engine/GameEngine.helpers';
import {
  quickGameConditions,
  quickGameMinefields,
} from '@/lib/quick-game/quickGameOpponent';
import { GameSide, type IGameUnit } from '@/types/gameplay';
import { IQuickGameForce, IQuickGameInstance } from '@/types/quickgame';
import { resolveBattleSeed } from '@/utils/gameplay/identitySeed';

import { adaptUnits } from './useQuickGameStore.units';

export { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
export { useGameplayStore } from '@/stores/useGameplayStore';

type AdaptedQuickGameUnits = Awaited<ReturnType<typeof adaptUnits>>;

interface QuickGameBattleSetup {
  readonly playerAdapted: AdaptedQuickGameUnits;
  readonly opponentAdapted: AdaptedQuickGameUnits;
  readonly gameUnits: IGameUnit[];
}

export async function prepareQuickGameBattle(
  game: IQuickGameInstance,
): Promise<QuickGameBattleSetup> {
  const playerAdapted = await adaptUnits(
    game.playerForce.units,
    GameSide.Player,
  );
  const opponentAdapted = await adaptUnits(
    game.opponentForce?.units ?? [],
    GameSide.Opponent,
  );

  return {
    playerAdapted,
    opponentAdapted,
    gameUnits: [
      ...buildGameUnits(game.playerForce.units, GameSide.Player),
      ...buildGameUnits(game.opponentForce?.units ?? [], GameSide.Opponent),
    ],
  };
}

function buildGameUnits(
  units: IQuickGameForce['units'],
  side: GameSide,
): IGameUnit[] {
  return units.map((unit) => ({
    id: unit.instanceId,
    name: unit.name,
    side,
    unitRef: unit.sourceUnitId,
    pilotRef: unit.pilotName ?? 'Unknown',
    gunnery: unit.gunnery,
    piloting: unit.piloting,
  }));
}

// Threads the quick-game page's `?seed=N` debug override (design D5) into
// the engine's dice seed; `null`/`undefined` (absent/invalid query value)
// falls back to `Date.now()`, matching pre-change behavior exactly. The same
// seed lays the mines and damages a Battered Force, so the units to fight
// with come back with the engine.
export function createEngineForQuickGame(
  game: IQuickGameInstance,
  { playerAdapted, gameUnits }: QuickGameBattleSetup,
  seedOverride?: number | null,
): { engine: GameEngine; gameUnits: readonly IGameUnit[] } {
  const mapRadius = game.scenario?.mapPreset.radius ?? 7;
  const grid = game.scenario?.generatedMap
    ? createGridFromGeneratedMap(mapRadius, game.scenario.generatedMap)
    : undefined;

  const seed = seedOverride ?? Date.now();
  const engine = createLiveBattleEngine({
    seed,
    mapRadius,
    turnLimit: game.scenario?.turnLimit,
    grid,
    environmentalConditions: quickGameConditions(game),
    optionalRules: game.scenarioConfig.optionalRules,
    minefields: quickGameMinefields(
      game,
      grid ?? createMinimalGrid(mapRadius),
      seed,
    ),
  });
  return {
    engine,
    gameUnits: withBatteredForce(
      game.scenario?.modifiers ?? [],
      gameUnits,
      playerAdapted,
      resolveBattleSeed(seed),
    ),
  };
}
