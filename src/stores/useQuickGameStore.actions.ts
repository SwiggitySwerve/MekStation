import {
  quickGameOpponentForce,
  quickGameScenarioRequest,
} from '@/lib/quick-game/quickGameOpponent';
import { scenarioGenerator } from '@/services/generators';
import { GameStatus, type IGameEvent } from '@/types/gameplay';
import {
  QuickGameStep,
  QUICK_GAME_FORCE_READINESS_ERROR,
  hasReadyQuickGameForces,
} from '@/types/quickgame';

import type { QuickGameStore } from './useQuickGameStore.types';

import {
  completeQuickGame,
  quickGameWinner,
} from './useQuickGameStore.helpers';
import { loadBattle } from './useQuickGameStore.loadBattle';

type SetFn = (
  partial:
    | Partial<QuickGameStore>
    | ((state: QuickGameStore) => Partial<QuickGameStore>),
) => void;
type GetFn = () => QuickGameStore;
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
          const scenario = scenarioGenerator.generate(
            quickGameScenarioRequest(game, Date.now()),
          );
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
        const battle = await loadBattle();
        const setup = await battle.prepareQuickGameBattle(game);
        const { playerAdapted, opponentAdapted } = setup;
        const { engine, gameUnits } = battle.createEngineForQuickGame(
          game,
          setup,
          seedOverride,
        );
        const session = engine.runToCompletion(
          playerAdapted,
          opponentAdapted,
          gameUnits,
        );

        battle.useGameplayStore.getState().setSession(session);

        set({
          game: {
            ...completeQuickGame(
              game,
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
        const battle = await loadBattle();
        const setup = await battle.prepareQuickGameBattle(game);
        const { playerAdapted, opponentAdapted } = setup;
        const { engine, gameUnits } = battle.createEngineForQuickGame(
          game,
          setup,
          seedOverride,
        );
        const interactiveSession = engine.createInteractiveSession(
          playerAdapted,
          opponentAdapted,
          gameUnits,
        );
        const session = interactiveSession.getSession();

        await battle.persistInteractiveLaunchRecoveryLog(session);
        battle.useGameplayStore
          .getState()
          .setSpectatorMode(interactiveSession, {
            enabled: true,
            playing: true,
            speed: 1,
          });

        set({
          game: {
            ...game,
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
        const battle = await loadBattle();
        const setup = await battle.prepareQuickGameBattle(game);
        const { playerAdapted, opponentAdapted } = setup;
        const { engine, gameUnits } = battle.createEngineForQuickGame(
          game,
          setup,
          seedOverride,
        );
        const interactiveSession = engine.createInteractiveSession(
          playerAdapted,
          opponentAdapted,
          gameUnits,
        );
        const session = interactiveSession.getSession();

        await battle.persistInteractiveLaunchRecoveryLog(session);
        battle.useGameplayStore
          .getState()
          .setInteractiveSession(interactiveSession);

        set({
          game: {
            ...game,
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
