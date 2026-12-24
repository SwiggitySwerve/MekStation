import type { GameEngine } from '@/engine/GameEngine';

import { withBatteredForce } from '@/constants/scenario/modifiers/batteredForce';
import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import {
  createGridFromGeneratedMap,
  createMinimalGrid,
} from '@/engine/GameEngine.helpers';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { asFought } from '@/lib/quick-game/quickGameAsFought';
import { withConvoyRoad } from '@/lib/quick-game/quickGameConvoyRoad';
import {
  quickGameConditions,
  quickGameMinefields,
  quickGameOpponentForce,
  quickGameScenarioRequest,
} from '@/lib/quick-game/quickGameOpponent';
import {
  quickGameMission,
  quickGameScenario,
} from '@/lib/quick-game/quickGameScenarios';
import { scenarioGenerator } from '@/services/generators';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  GameStatus,
  GameSide,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';
import {
  IQuickGameForce,
  IQuickGameInstance,
  QuickGameStep,
  QUICK_GAME_FORCE_READINESS_ERROR,
  hasReadyQuickGameForces,
} from '@/types/quickgame';
import { resolveBattleSeed } from '@/utils/gameplay/identitySeed';

import type { QuickGameStore } from './useQuickGameStore.types';

import {
  adaptUnits,
  completeQuickGame,
  quickGameWinner,
} from './useQuickGameStore.helpers';

// Threads the quick-game page's `?seed=N` debug override (design D5) into
// the engine's dice seed; `null`/`undefined` (absent/invalid query value)
// falls back to `Date.now()`, matching pre-change behavior exactly. The same
// seed lays the mines and damages a Battered Force, so the units to fight
// with come back with the engine.
function createEngineForQuickGame(
  game: IQuickGameInstance,
  { playerAdapted, gameUnits }: QuickGameBattleSetup,
  seedOverride?: number | null,
): { engine: GameEngine; gameUnits: readonly IGameUnit[] } {
  const mapRadius = game.scenario?.mapPreset.radius ?? 7;
  const grid = game.scenario?.generatedMap
    ? createGridFromGeneratedMap(
        mapRadius,
        withConvoyRoad(
          game.scenario.generatedMap,
          mapRadius,
          game.scenarioConfig,
        ),
      )
    : undefined;

  const seed = seedOverride ?? Date.now();
  const engine = createLiveBattleEngine({
    seed,
    mapRadius,
    turnLimit: game.scenario?.turnLimit,
    grid,
    environmentalConditions: quickGameConditions(game),
    optionalRules: game.scenarioConfig.optionalRules,
    mission: quickGameMission(game),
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

type SetFn = (
  partial:
    | Partial<QuickGameStore>
    | ((state: QuickGameStore) => Partial<QuickGameStore>),
) => void;
type GetFn = () => QuickGameStore;
type AdaptedQuickGameUnits = Awaited<ReturnType<typeof adaptUnits>>;

interface QuickGameBattleSetup {
  /** The game as fought, with a convoy's trucks and the reinforcements. */
  readonly game: IQuickGameInstance;
  readonly playerAdapted: AdaptedQuickGameUnits;
  readonly opponentAdapted: AdaptedQuickGameUnits;
  readonly gameUnits: IGameUnit[];
}

async function prepareQuickGameBattle(
  setupGame: IQuickGameInstance,
): Promise<QuickGameBattleSetup> {
  const game = asFought(setupGame);
  const playerAdapted = await adaptUnits(
    game.playerForce.units,
    GameSide.Player,
  );
  const opponentAdapted = await adaptUnits(
    game.opponentForce?.units ?? [],
    GameSide.Opponent,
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

export function createScenarioActions(
  set: SetFn,
  get: GetFn,
): {
  generateScenario: () => void;
  drawAnotherOpponent: () => void;
} {
  return {
    generateScenario: (): void => {
      const { game } = get();
      if (!game) {
        set({ error: 'No active game' });
        return;
      }

      if (game.playerForce.units.length === 0) {
        set({ error: 'Add at least one unit to generate scenario' });
        return;
      }

      set({ isLoading: true, error: null });

      setTimeout(() => {
        try {
          const drawn = scenarioGenerator.generate(
            quickGameScenarioRequest(game, Date.now()),
          );
          // A mission is named as the setup names it (Convoy Raid shares the
          // escort scenario).
          const { label, mission } = quickGameScenario(game.scenarioConfig);
          const scenario = mission
            ? { ...drawn, template: { ...drawn.template, name: label } }
            : drawn;
          const opponentForce = quickGameOpponentForce(scenario.opFor);
          const generatedGame = { ...game, scenario, opponentForce };
          if (!hasReadyQuickGameForces(generatedGame)) {
            set({ error: QUICK_GAME_FORCE_READINESS_ERROR, isLoading: false });
            return;
          }

          set({
            game: generatedGame,
            isLoading: false,
            isDirty: true,
          });
        } catch (error) {
          set({
            error:
              error instanceof Error
                ? error.message
                : 'Failed to generate scenario',
            isLoading: false,
          });
        }
      }, 0);
    },

    drawAnotherOpponent: (): void => {
      const { game, isLoading } = get();
      if (!game?.scenario || isLoading) return;
      try {
        const opFor = scenarioGenerator.generateOpponent(
          quickGameScenarioRequest(game, Date.now()),
          game.scenario.template,
          game.scenario.opFor,
        );
        const redrawn = {
          ...game,
          scenario: { ...game.scenario, opFor },
          opponentForce: quickGameOpponentForce(opFor),
        };
        set(
          hasReadyQuickGameForces(redrawn)
            ? { game: redrawn, isDirty: true, error: null }
            : { error: QUICK_GAME_FORCE_READINESS_ERROR },
        );
      } catch (error) {
        set({
          error:
            error instanceof Error
              ? error.message
              : 'Failed to draw another opponent',
        });
      }
    },
  };
}

export function createBattleActions(
  set: SetFn,
  get: GetFn,
): {
  startBattle: () => Promise<void>;
  startSpectatorMode: () => Promise<void>;
  startInteractiveSkirmish: () => Promise<void>;
} {
  return {
    startBattle: async (): Promise<void> => {
      const { game, seedOverride } = get();
      if (!hasReadyQuickGameForces(game)) {
        set({
          error: game?.opponentForce
            ? QUICK_GAME_FORCE_READINESS_ERROR
            : 'No active game or opponent force',
        });
        return;
      }

      set({ isLoading: true, error: null });

      try {
        const setup = await prepareQuickGameBattle(game);
        const { playerAdapted, opponentAdapted } = setup;
        const { engine, gameUnits } = createEngineForQuickGame(
          setup.game,
          setup,
          seedOverride,
        );
        const session = engine.runToCompletion(
          playerAdapted,
          opponentAdapted,
          gameUnits,
        );

        useGameplayStore.getState().setSession(session);

        set({
          game: {
            ...completeQuickGame(
              setup.game,
              quickGameWinner(session.currentState.result?.winner),
              session.currentState.result?.reason ?? 'Battle concluded',
              new Date().toISOString(),
            ),
            events: session.events as IGameEvent[],
            turn: session.currentState.turn,
          },
          isLoading: false,
          isDirty: true,
        });
      } catch (error) {
        set({
          error:
            error instanceof Error ? error.message : 'Failed to resolve battle',
          isLoading: false,
        });
      }
    },

    startSpectatorMode: async (): Promise<void> => {
      const { game, seedOverride } = get();
      if (!hasReadyQuickGameForces(game)) {
        set({
          error: game?.opponentForce
            ? QUICK_GAME_FORCE_READINESS_ERROR
            : 'No active game or opponent force',
        });
        return;
      }

      set({ isLoading: true, error: null });

      try {
        const setup = await prepareQuickGameBattle(game);
        const { playerAdapted, opponentAdapted } = setup;
        const { engine, gameUnits } = createEngineForQuickGame(
          setup.game,
          setup,
          seedOverride,
        );
        const interactiveSession = engine.createInteractiveSession(
          playerAdapted,
          opponentAdapted,
          gameUnits,
        );
        const session = interactiveSession.getSession();

        await persistInteractiveLaunchRecoveryLog(session);
        useGameplayStore.getState().setSpectatorMode(interactiveSession, {
          enabled: true,
          playing: true,
          speed: 1,
        });

        set({
          game: {
            ...setup.game,
            status: GameStatus.Active,
            step: QuickGameStep.Playing,
            activeTacticalSession: {
              id: session.matchId ?? session.id,
              mode: 'spectator',
            },
          },
          isLoading: false,
          isDirty: true,
        });
      } catch (error) {
        set({
          error:
            error instanceof Error
              ? error.message
              : 'Failed to start spectator mode',
          isLoading: false,
        });
      }
    },

    startInteractiveSkirmish: async (): Promise<void> => {
      const { game, seedOverride } = get();
      if (!hasReadyQuickGameForces(game)) {
        set({
          error: game?.opponentForce
            ? QUICK_GAME_FORCE_READINESS_ERROR
            : 'No active game or opponent force',
        });
        return;
      }

      set({ isLoading: true, error: null });

      try {
        const setup = await prepareQuickGameBattle(game);
        const { playerAdapted, opponentAdapted } = setup;
        const { engine, gameUnits } = createEngineForQuickGame(
          setup.game,
          setup,
          seedOverride,
        );
        const interactiveSession = engine.createInteractiveSession(
          playerAdapted,
          opponentAdapted,
          gameUnits,
        );
        const session = interactiveSession.getSession();

        await persistInteractiveLaunchRecoveryLog(session);
        useGameplayStore.getState().setInteractiveSession(interactiveSession);

        set({
          game: {
            ...setup.game,
            status: GameStatus.Active,
            step: QuickGameStep.Playing,
            turn: 1,
            activeTacticalSession: {
              id: session.matchId ?? session.id,
              mode: 'interactive',
            },
          },
          isLoading: false,
          isDirty: true,
        });
      } catch (error) {
        set({
          error:
            error instanceof Error
              ? error.message
              : 'Failed to start interactive skirmish',
          isLoading: false,
        });
      }
    },
  };
}
