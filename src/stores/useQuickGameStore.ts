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
import { GameStatus, GamePhase, type IGameEvent } from '@/types/gameplay';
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
        set({ game, isDirty: true, error: null });
      },

      setSeedOverride: (seed: number | null) => {
        // Debug `?seed=N` override, set once by the quick-game page after it
        // parses `router.query.seed` (design D5). Read by the three battle
        // start actions via `get().seedOverride` in `useQuickGameStore.actions.ts`.
        set({ seedOverride: seed });
      },

      clearGame: () => {
        set({ game: null, isDirty: false, error: null });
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
          const units = [...game.playerForce.units, unit];
          const totals = computeQuickGameForceTotals(units);

          const playerForce: IQuickGameForce = {
            ...game.playerForce,
            units,
            totalBV: totals.totalBV,
            totalTonnage: totals.totalTonnage,
          };

          set({
            game: { ...game, playerForce },
            isDirty: true,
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
        const totals = computeQuickGameForceTotals(units);

        const playerForce: IQuickGameForce = {
          ...game.playerForce,
          units,
          totalBV: totals.totalBV,
          totalTonnage: totals.totalTonnage,
        };

        set({
          game: { ...game, playerForce },
          isDirty: true,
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
          const totals = computeQuickGameForceTotals(units);

          const playerForce: IQuickGameForce = {
            ...game.playerForce,
            units,
            totalBV: totals.totalBV,
            totalTonnage: totals.totalTonnage,
          };

          set({
            game: { ...game, playerForce },
            isDirty: true,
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
          isDirty: true,
        });
      },

      ...createScenarioActions(set, get),

      // =========================================================================
      // Step Navigation
      // =========================================================================

      nextStep: () => {
        const { game } = get();
        if (!game) return;

        const stepOrder: QuickGameStep[] = [
          QuickGameStep.SelectUnits,
          QuickGameStep.ConfigureScenario,
          QuickGameStep.Review,
        ];

        const currentIndex = stepOrder.indexOf(game.step);
        if (currentIndex >= 0 && currentIndex < stepOrder.length - 1) {
          // Validate before advancing
          if (
            game.step === QuickGameStep.SelectUnits &&
            game.playerForce.units.length === 0
          ) {
            set({ error: 'Add at least one unit to continue' });
            return;
          }

          set({
            game: { ...game, step: stepOrder[currentIndex + 1] },
            isDirty: true,
            error: null,
          });
        }
      },

      previousStep: () => {
        const { game } = get();
        if (!game) return;

        const stepOrder: QuickGameStep[] = [
          QuickGameStep.SelectUnits,
          QuickGameStep.ConfigureScenario,
          QuickGameStep.Review,
        ];

        const currentIndex = stepOrder.indexOf(game.step);
        if (currentIndex > 0) {
          set({
            game: { ...game, step: stepOrder[currentIndex - 1] },
            isDirty: true,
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
          isDirty: true,
          error: null,
        });
        return true;
      },

      ...createBattleActions(set, get),

      recordEvent: (event: IGameEvent) => {
        const { game } = get();
        if (!game) return;

        set({
          game: {
            ...game,
            events: [...game.events, event],
          },
          isDirty: true,
        });
      },

      endGame: (winner: 'player' | 'opponent' | 'draw', reason: string) => {
        const { game } = get();
        if (
          !game ||
          game.status !== GameStatus.Active ||
          game.step !== QuickGameStep.Playing
        )
          return;

        set({
          game: completeQuickGame(
            game,
            winner,
            reason,
            new Date().toISOString(),
          ),
          isDirty: true,
        });
      },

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
          isDirty: true,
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

          const totals = computeQuickGameForceTotals(resetPlayerUnits);
          newGame.playerForce = {
            ...game.playerForce,
            units: resetPlayerUnits,
            totalBV: totals.totalBV,
            totalTonnage: totals.totalTonnage,
          };
          newGame.scenarioConfig = { ...game.scenarioConfig };
        }

        set({ game: newGame, isDirty: true, error: null });
      },

      // =========================================================================
      // Session Storage
      // =========================================================================

      restoreFromSession: () => {
        // This is handled by zustand persist middleware
        // Return true if there's a game to restore
        const { game } = get();
        return game !== null;
      },

      saveToSession: () => {
        // This is handled by zustand persist middleware automatically
        set({ isDirty: false });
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
