/**
 * What the Quick Game store needs only to start a battle: the engine, the unit
 * adapter and the battle's own store. They are larger than the setup screens,
 * so the start actions load this file on demand.
 */

import type { IAutomaticBattle } from '@/engine/createLiveBattleEngine';
import type { GameEngine } from '@/engine/GameEngine';

import { withBatteredForce } from '@/constants/scenario/modifiers/batteredForce';
import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import {
  createGridFromGeneratedMap,
  createMinimalGrid,
} from '@/engine/GameEngine.helpers';
import { asFought } from '@/lib/quick-game/quickGameAsFought';
import { withConvoyRoad } from '@/lib/quick-game/quickGameConvoyRoad';
import {
  quickGameConditions,
  quickGameMinefields,
  quickGameRules,
} from '@/lib/quick-game/quickGameOpponent';
import { quickGameMission } from '@/lib/quick-game/quickGameScenarios';
import { GameSide, type IGameUnit } from '@/types/gameplay';
import { IQuickGameForce, IQuickGameInstance } from '@/types/quickgame';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { hiddenInformationOf } from '@/utils/gameplay/hiddenInformation';
import { resolveBattleSeed } from '@/utils/gameplay/identitySeed';
import { loadTogether } from '@/utils/loadTogether';

import { adaptUnits } from './useQuickGameStore.units';

export { playBattleInWorker } from '@/lib/encounters/playRunsInWorker';
export { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
export { useGameplayStore } from '@/stores/useGameplayStore';

type AdaptedQuickGameUnits = Awaited<ReturnType<typeof adaptUnits>>;

interface QuickGameBattleSetup {
  /** The game as fought, with a convoy's trucks and the reinforcements. */
  readonly game: IQuickGameInstance;
  readonly playerAdapted: AdaptedQuickGameUnits;
  readonly opponentAdapted: AdaptedQuickGameUnits;
  readonly gameUnits: IGameUnit[];
}

export async function prepareQuickGameBattle(
  setupGame: IQuickGameInstance,
): Promise<QuickGameBattleSetup> {
  const game = asFought(setupGame);
  const [playerAdapted, opponentAdapted] = await loadTogether(
    [
      [game.playerForce.units, GameSide.Player],
      [game.opponentForce?.units ?? [], GameSide.Opponent],
    ] as const,
    ([units, side]) => adaptUnits(units, side),
  );

  return {
    game,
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
    ...(unit.arrivesOnTurn === undefined
      ? {}
      : { arrivesOnTurn: unit.arrivesOnTurn }),
  }));
}

// Threads the quick-game page's `?seed=N` debug override (design D5) into
// the engine's dice seed; `null`/`undefined` (absent/invalid query value)
// falls back to `Date.now()`, matching pre-change behavior exactly. The same
// seed lays the mines and damages a Battered Force, so the units to fight
// with come back with the engine's settings. Only a battle the player `fights`
// hides anything: who watches one sees both sides.
export function automaticQuickGame(
  { game, playerAdapted, opponentAdapted, gameUnits }: QuickGameBattleSetup,
  seedOverride?: number | null,
  fights = false,
): IAutomaticBattle {
  const mapRadius = game.scenario?.mapPreset.radius ?? 7;
  const hidden =
    fights && game.scenarioConfig.hiddenInformation
      ? {
          ...hiddenInformationOf(game.scenarioConfig.hiddenInformation),
          deployRow: hiddenDeployRow(mapRadius),
        }
      : undefined;
  const grid = game.scenario?.generatedMap
    ? createGridFromGeneratedMap(
        mapRadius,
        withConvoyRoad(
          game.scenario.generatedMap,
          mapRadius,
          game.scenarioConfig,
          hidden?.deployRow,
        ),
      )
    : undefined;

  const seed = seedOverride ?? Date.now();
  const engineConfig = {
    seed,
    mapRadius,
    turnLimit: game.scenario?.turnLimit,
    grid,
    environmentalConditions: quickGameConditions(game),
    optionalRules: quickGameRules(game),
    mission: quickGameMission(game),
    minefields: quickGameMinefields(
      game,
      grid ?? createMinimalGrid(mapRadius),
      seed,
      hidden?.deployRow,
    ),
    ...(hidden && { hidden }),
  };
  return {
    engineConfig,
    playerUnits: playerAdapted,
    opponentUnits: opponentAdapted,
    gameUnits: withBatteredForce(
      game.scenario?.modifiers ?? [],
      gameUnits,
      playerAdapted,
      resolveBattleSeed(seed),
    ),
  };
}

/** The same battle with its engine, to be played one order at a time. */
export function createEngineForQuickGame(
  setup: QuickGameBattleSetup,
  seedOverride?: number | null,
  fights = false,
): { engine: GameEngine; gameUnits: readonly IGameUnit[] } {
  const { engineConfig, gameUnits } = automaticQuickGame(
    setup,
    seedOverride,
    fights,
  );
  return { engine: createLiveBattleEngine(engineConfig), gameUnits };
}
