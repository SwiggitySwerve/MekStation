/**
 * Quick Game Store
 * Zustand store for quick session mode - standalone games without campaign persistence.
 * Uses session storage to survive page refreshes but clears on tab close.
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import {
  applyQuickGameUnitSkills,
  computeQuickGameForceTotals,
  createQuickGameUnitRecord,
} from '@/lib/battle-session/quickGameBV';
import { isChosenUnit } from '@/lib/quick-game/quickGameAsFought';
import { GameStatus, GamePhase } from '@/types/gameplay';
import {
  IQuickGameUnitRequest,
  IQuickGameScenarioConfig,
  IQuickGameForce,
  QuickGameStep,
  createQuickGameInstance,
  canStartGame,
  QUICK_GAME_STORAGE_KEY,
} from '@/types/quickgame';

import {
  createScenarioActions,
  createBattleActions,
} from './useQuickGameStore.actions';
import {
  completeQuickGame,
  getQuickGameCompletion,
} from './useQuickGameStore.helpers';
import { QuickGameStore, initialState } from './useQuickGameStore.types';

const STEP_ORDER: readonly QuickGameStep[] = [
  QuickGameStep.SelectUnits,
  QuickGameStep.ConfigureScenario,
  QuickGameStep.Review,
];

/** The force with these units and the totals they make. */
function withUnits(
  force: IQuickGameForce,
  units: IQuickGameForce['units'],
): IQuickGameForce {
  const { totalBV, totalTonnage } = computeQuickGameForceTotals(units);
  return { ...force, units, totalBV, totalTonnage };
}

// =============================================================================
// Store
// =============================================================================

export const useQuickGameStore = create<QuickGameStore>()(
  persist(
    (set, get) => ({
      ...initialState,

      // =========================================================================
      // Game Lifecycle
      // =========================================================================

      startNewGame: () => {
        const game = createQuickGameInstance();
        set({ game, error: null });
      },

      setSeedOverride: (seed: number | null) => {
        // The seed from ?seed=, for repeatable battles.
        set({ seedOverride: seed });
      },

      clearGame: () => {
        set({ game: null, error: null });
      },

      clearError: () => {
        set({ error: null });
      },

      // =========================================================================
      // Unit Management
      // =========================================================================

      addUnit: (request: IQuickGameUnitRequest) => {
        const { game } = get();
        if (!game) {
          set({ error: 'No active game' });
          return;
        }

        try {
          const unit = createQuickGameUnitRecord(request);
          const playerForce = withUnits(game.playerForce, [
            ...game.playerForce.units,
            unit,
          ]);

          set({
            game: { ...game, playerForce },
          });
        } catch (error) {
          set({
            error:
              error instanceof Error
                ? error.message
                : 'Invalid Battle Value for unit',
          });
        }
      },

      removeUnit: (instanceId: string) => {
        const { game } = get();
        if (!game) {
          set({ error: 'No active game' });
          return;
        }

        const units = game.playerForce.units.filter(
          (u) => u.instanceId !== instanceId,
        );
        const playerForce = withUnits(game.playerForce, units);

        set({
          game: { ...game, playerForce },
        });
      },

      updateUnitSkills: (
        instanceId: string,
        gunnery: number,
        piloting: number,
      ) => {
        const { game } = get();
        if (!game) {
          set({ error: 'No active game' });
          return;
        }

        try {
          const units = game.playerForce.units.map((u) =>
            u.instanceId === instanceId
              ? applyQuickGameUnitSkills(u, gunnery, piloting)
              : u,
          );
          const playerForce = withUnits(game.playerForce, units);

          set({
            game: { ...game, playerForce },
          });
        } catch (error) {
          set({
            error:
              error instanceof Error
                ? error.message
                : 'Invalid Battle Value for unit',
          });
        }
      },

      // =========================================================================
      // Scenario Configuration
      // =========================================================================

      setScenarioConfig: (config: Partial<IQuickGameScenarioConfig>) => {
        const { game } = get();
        if (!game) {
          set({ error: 'No active game' });
          return;
        }

        set({
          game: {
            ...game,
            scenarioConfig: { ...game.scenarioConfig, ...config },
          },
        });
      },

      ...createScenarioActions(set, get),

      setBattlefield: (scenarioId, battlefield) => {
        const { game } = get();
        if (game?.scenario?.id !== scenarioId) return;
        const scenario = { ...game.scenario, battlefield };
        set({ game: { ...game, scenario } });
      },

      // =========================================================================
      // Step Navigation
      // =========================================================================

      nextStep: () => {
        const { game } = get();
        if (!game) return;

        const currentIndex = STEP_ORDER.indexOf(game.step);
        if (currentIndex >= 0 && currentIndex < STEP_ORDER.length - 1) {
          // Validate before advancing
          if (
            game.step === QuickGameStep.SelectUnits &&
            game.playerForce.units.length === 0
          ) {
            set({ error: 'Add at least one unit to continue' });
            return;
          }

          set({
            game: { ...game, step: STEP_ORDER[currentIndex + 1] },
            error: null,
          });
        }
      },

      previousStep: () => {
        const { game, isStoringBattle, stopDrawing, stopBattle } = get();
        if (!game || isStoringBattle) return;

        const currentIndex = STEP_ORDER.indexOf(game.step);
        if (currentIndex > 0) {
          stopDrawing();
          stopBattle();
          set({
            game: { ...game, step: STEP_ORDER[currentIndex - 1] },
            error: null,
          });
        }
      },

      // =========================================================================
      // Game Control
      // =========================================================================

      startGame: () => {
        const { game } = get();
        if (!game) {
          set({ error: 'No active game' });
          return false;
        }

        if (!canStartGame(game)) {
          set({ error: 'Cannot start game - setup incomplete' });
          return false;
        }

        set({
          game: {
            ...game,
            status: GameStatus.Active,
            step: QuickGameStep.Playing,
            turn: 1,
            phase: GamePhase.Initiative,
          },
          error: null,
        });
        return true;
      },

      ...createBattleActions(set, get),

      reconcileTacticalCompletion: (expectedGameId, session) => {
        const { game } = get();
        const completion = getQuickGameCompletion(
          game,
          expectedGameId,
          session,
        );
        if (!game || !completion) return;
        set({
          game: {
            ...completeQuickGame(
              game,
              completion.winner,
              completion.reason,
              completion.endedAt,
            ),
            events: [...session.events],
            turn: session.currentState.turn,
          },
          isLoading: false,
        });
      },

      playAgain: (resetUnits: boolean) => {
        const { game } = get();
        if (!game) return;

        // Create new game instance
        const newGame = createQuickGameInstance();

        if (!resetUnits) {
          // Keep the same units but reset their damage and restore armor/structure to max
          // Trucks and reinforcements belong to the battle, not to the chosen force.
          const resetPlayerUnits = game.playerForce.units
            .filter(isChosenUnit)
            .map((unit) => ({
              ...unit,
              instanceId: `unit-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
              heat: 0,
              isDestroyed: false,
              isWithdrawn: false,
              armor: { ...unit.maxArmor },
              structure: { ...unit.maxStructure },
            }));

          newGame.playerForce = withUnits(game.playerForce, resetPlayerUnits);
          newGame.scenarioConfig = { ...game.scenarioConfig };
        }

        set({ game: newGame, error: null });
      },
    }),
    {
      name: QUICK_GAME_STORAGE_KEY,
      storage: createJSONStorage(() => window.sessionStorage),
      partialize: (state) => ({
        game: state.game,
      }),
    },
  ),
);

export function useQuickGameSelector<T>(
  selector: (state: QuickGameStore) => T,
): T {
  return useQuickGameStore(selector);
}
