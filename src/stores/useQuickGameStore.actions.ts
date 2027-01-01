import { loadEnemyForces } from '@/constants/scenario/rats';
import {
  quickGameOpponentForce,
  quickGameScenarioRequest,
} from '@/lib/quick-game/quickGameOpponent';
import { quickGameScenario } from '@/lib/quick-game/quickGameScenarios';
import { scenarioGenerator } from '@/services/generators';
import { GameStatus, type IGameEvent } from '@/types/gameplay';
import {
  QuickGameStep,
  QUICK_GAME_FORCE_READINESS_ERROR,
  hasReadyQuickGameForces,
  type IQuickGameInstance,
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
  stopDrawing: () => void;
} {
  let drawing: symbol | undefined;

  /**
   * Waits for the enemy unit lists, then stores what `draw` makes of the game
   * as it is by then, so edits made meanwhile are kept. A game that was closed
   * or replaced is left alone, and so is one whose player went back.
   */
  const drawFor = async (
    gameId: string,
    draw: (game: IQuickGameInstance) => Partial<QuickGameStore>,
    failure: string,
  ): Promise<void> => {
    const request = Symbol('draw');
    drawing = request;
    set({ isLoading: true, error: null });
    let result: Partial<QuickGameStore>;
    try {
      // The loading state is shown before the draw holds the thread.
      await new Promise((resolve) => setTimeout(resolve, 0));
      await loadEnemyForces();
      if (request !== drawing) return;
      const game = get().game;
      result = game?.id === gameId ? draw(game) : {};
    } catch (error) {
      if (request !== drawing) return;
      result =
        get().game?.id === gameId
          ? { error: error instanceof Error ? error.message : failure }
          : {};
    }
    drawing = undefined;
    set({ ...result, isLoading: false });
  };

  return {
    stopDrawing: (): void => {
      if (!drawing) return;
      drawing = undefined;
      set({ isLoading: false });
    },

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

      void drawFor(
        game.id,
        (game) => {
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
          return hasReadyQuickGameForces(generatedGame)
            ? { game: generatedGame }
            : { error: QUICK_GAME_FORCE_READINESS_ERROR };
        },
        'Failed to generate scenario',
      );
    },

    drawAnotherOpponent: (): void => {
      const { game, isLoading } = get();
      if (!game?.scenario || isLoading) return;
      void drawFor(
        game.id,
        (game) => {
          const { scenario } = game;
          if (!scenario) return {};
          const opFor = scenarioGenerator.generateOpponent(
            quickGameScenarioRequest(game, Date.now()),
            scenario.template,
            scenario.opFor,
          );
          const redrawn = {
            ...game,
            scenario: { ...scenario, opFor },
            opponentForce: quickGameOpponentForce(opFor),
          };
          return hasReadyQuickGameForces(redrawn)
            ? { game: redrawn }
            : { error: QUICK_GAME_FORCE_READINESS_ERROR };
        },
        'Failed to draw another opponent',
      );
    },
  };
}

export function createBattleActions(
  set: SetFn,
  get: GetFn,
): {
  startBattle: () => Promise<void>;
  stopBattle: () => void;
  startSpectatorMode: () => Promise<void>;
  startInteractiveSkirmish: () => Promise<void>;
} {
  let playing: AbortController | undefined;

  /**
   * Begins loading a battle of `game`; a second start replaces the first, so
   * one battle is recorded once. `wanted` turns false once the player leaves,
   * goes back, starts again, or closes or replaces the game. Nothing begins
   * while a battle is being stored.
   */
  const beginBattle = (gameId: string) => {
    if (get().isStoringBattle) return undefined;
    playing?.abort();
    const controller = new AbortController();
    playing = controller;
    const { signal } = controller;
    set({ isLoading: true, error: null });
    const wanted = (): boolean => {
      // Leaving during a write cancels opening the battle. The game still
      // owns the write and must report a failure when the player returns.
      if (playing !== controller) return false;
      if (get().game?.id === gameId) return true;
      set({ isLoading: false });
      return false;
    };
    /**
     * Stores a battle to play or watch, then opens it. From the first write it
     * belongs to its game: the player cannot go back, and one who left the page
     * finds it there, not opened over what they do now.
     */
    const storeAndOpen = async (
      store: () => Promise<void>,
      open: () => void,
      started: IQuickGameInstance,
    ): Promise<void> => {
      set({ isStoringBattle: true });
      await store();
      if (get().game?.id !== gameId) return;
      if (!signal.aborted) open();
      set({ game: started, isLoading: false, isStoringBattle: false });
    };
    const done = (): void => {
      if (playing !== controller) return;
      playing = undefined;
      set({ isLoading: false, isStoringBattle: false });
    };
    return { signal, wanted, storeAndOpen, done };
  };

  return {
    stopBattle: () => {
      if (!playing) return;
      playing.abort();
      if (get().isStoringBattle) return;
      playing = undefined;
      set({ isLoading: false });
    },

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

      const begun = beginBattle(game.id);
      if (!begun) return;
      const { signal, wanted, done } = begun;

      try {
        const battle = await loadBattle();
        const setup = await battle.prepareQuickGameBattle(game);
        const session = await battle.playBattleInWorker(
          battle.automaticQuickGame(setup, seedOverride),
          signal,
        );
        if (!session || !wanted()) return;

        battle.useGameplayStore.getState().setSession(session);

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
        });
      } catch (error) {
        if (!wanted()) return;
        set({
          error:
            error instanceof Error ? error.message : 'Failed to resolve battle',
          isLoading: false,
        });
      } finally {
        done();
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

      const begun = beginBattle(game.id);
      if (!begun) return;
      const { wanted, storeAndOpen, done } = begun;

      try {
        const battle = await loadBattle();
        const setup = await battle.prepareQuickGameBattle(game);
        if (!wanted()) return;
        const { playerAdapted, opponentAdapted } = setup;
        const { engine, gameUnits } = battle.createEngineForQuickGame(
          setup,
          seedOverride,
        );
        const interactiveSession = engine.createInteractiveSession(
          playerAdapted,
          opponentAdapted,
          gameUnits,
        );
        const session = interactiveSession.getSession();

        await storeAndOpen(
          () =>
            battle.persistInteractiveLaunchRecoveryLog(
              session,
              undefined,
              undefined,
              true,
            ),
          () =>
            battle.useGameplayStore
              .getState()
              .setSpectatorMode(interactiveSession, {
                enabled: true,
                playing: true,
                speed: 1,
              }),
          {
            ...setup.game,
            status: GameStatus.Active,
            step: QuickGameStep.Playing,
            activeTacticalSession: {
              id: session.matchId ?? session.id,
              mode: 'spectator',
            },
          },
        );
      } catch (error) {
        if (!wanted()) return;
        set({
          error:
            error instanceof Error
              ? error.message
              : 'Failed to start spectator mode',
          isLoading: false,
        });
      } finally {
        done();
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

      const begun = beginBattle(game.id);
      if (!begun) return;
      const { wanted, storeAndOpen, done } = begun;

      try {
        const battle = await loadBattle();
        const setup = await battle.prepareQuickGameBattle(game);
        if (!wanted()) return;
        const { playerAdapted, opponentAdapted } = setup;
        const { engine, gameUnits } = battle.createEngineForQuickGame(
          setup,
          seedOverride,
          true,
        );
        const interactiveSession = engine.createInteractiveSession(
          playerAdapted,
          opponentAdapted,
          gameUnits,
        );
        const session = interactiveSession.getSession();

        await storeAndOpen(
          () => battle.persistInteractiveLaunchRecoveryLog(session),
          () =>
            battle.useGameplayStore
              .getState()
              .setInteractiveSession(interactiveSession),
          {
            ...setup.game,
            status: GameStatus.Active,
            step: QuickGameStep.Playing,
            turn: 1,
            activeTacticalSession: {
              id: session.matchId ?? session.id,
              mode: 'interactive',
            },
          },
        );
      } catch (error) {
        if (!wanted()) return;
        set({
          error:
            error instanceof Error
              ? error.message
              : 'Failed to start interactive skirmish',
          isLoading: false,
        });
      } finally {
        done();
      }
    },
  };
}
