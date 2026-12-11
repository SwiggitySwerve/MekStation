/**
 * Award Store
 *
 * Zustand store for pilot award statistics and award notifications.
 * Uses localStorage for persistence.
 *
 * Earned awards are not kept here: the pilot vault (`IPilot.awards` in
 * `usePilotStore`, persisted through `/api/pilots`) is the one award record.
 *
 * @spec openspec/changes/add-awards-system/specs/awards/spec.md
 */

import { v4 as uuidv4 } from 'uuid';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import {
  IAward,
  IPilotStats,
  IAwardNotification,
  IAwardCheckResult,
  createEmptyPilotStats,
  calculateProgress,
} from '@/types/award';

import { getCriteriaValue } from './awardStoreUtils';

// =============================================================================
// Store State
// =============================================================================

interface AwardStoreState {
  /** Pilot statistics keyed by pilot ID */
  pilotStats: Record<string, IPilotStats>;
  /** Active notifications */
  notifications: IAwardNotification[];
  /** Loading state */
  isLoading: boolean;
  /** Error message */
  error: string | null;
}

interface AwardStoreActions {
  /** Get or create stats for a pilot */
  getPilotStats: (pilotId: string) => IPilotStats;
  /** Update pilot statistics */
  updatePilotStats: (pilotId: string, updates: Partial<IPilotStats>) => void;
  /** Update combat stats */
  updateCombatStats: (
    pilotId: string,
    updates: Partial<IPilotStats['combat']>,
  ) => void;
  /** Update career stats */
  updateCareerStats: (
    pilotId: string,
    updates: Partial<IPilotStats['career']>,
  ) => void;

  /** Check a specific award criteria */
  checkAwardCriteria: (pilotId: string, award: IAward) => IAwardCheckResult;

  /** Add a notification */
  addNotification: (award: IAward, pilotId: string, pilotName: string) => void;
  /** Dismiss a notification */
  dismissNotification: (notificationId: string) => void;
  /** Clear all notifications */
  clearNotifications: () => void;
  /** Get undismissed notifications */
  getActiveNotifications: () => IAwardNotification[];

  /** Reset survival streak (on ejection/death) */
  resetSurvivalStreak: (pilotId: string) => void;

  /** Clear error */
  clearError: () => void;
  /** Reset all data for a pilot */
  resetPilotData: (pilotId: string) => void;
}

type AwardStore = AwardStoreState & AwardStoreActions;

/**
 * Version 1 dropped `pilotAwards`: awards moved to the pilot vault. Nothing
 * in production ever wrote it, so a version 0 blob loses no real grants.
 */
const AWARD_STORE_PERSIST_VERSION = 1;

function migrateAwardStore(
  persistedState: unknown,
  version: number,
): Pick<AwardStoreState, 'pilotStats'> {
  const state = (persistedState ?? {}) as Record<string, unknown>;
  if (version < 1) {
    const { pilotAwards: _pilotAwards, ...rest } = state;
    return rest as Pick<AwardStoreState, 'pilotStats'>;
  }
  return state as Pick<AwardStoreState, 'pilotStats'>;
}

// =============================================================================
// Store Implementation
// =============================================================================

export const useAwardStore = create<AwardStore>()(
  persist(
    (set, get) => ({
      // State
      pilotStats: {},
      notifications: [],
      isLoading: false,
      error: null,

      // Get or create stats for a pilot
      getPilotStats: (pilotId: string) => {
        const stats = get().pilotStats[pilotId];
        if (stats) return stats;

        const newStats = createEmptyPilotStats();
        set((state) => ({
          pilotStats: { ...state.pilotStats, [pilotId]: newStats },
        }));
        return newStats;
      },

      // Update pilot statistics
      updatePilotStats: (pilotId: string, updates: Partial<IPilotStats>) => {
        const current = get().getPilotStats(pilotId);
        set((state) => ({
          pilotStats: {
            ...state.pilotStats,
            [pilotId]: {
              ...current,
              ...updates,
              updatedAt: new Date().toISOString(),
            },
          },
        }));
      },

      // Update combat stats
      updateCombatStats: (
        pilotId: string,
        updates: Partial<IPilotStats['combat']>,
      ) => {
        const current = get().getPilotStats(pilotId);
        set((state) => ({
          pilotStats: {
            ...state.pilotStats,
            [pilotId]: {
              ...current,
              combat: { ...current.combat, ...updates },
              updatedAt: new Date().toISOString(),
            },
          },
        }));
      },

      // Update career stats
      updateCareerStats: (
        pilotId: string,
        updates: Partial<IPilotStats['career']>,
      ) => {
        const current = get().getPilotStats(pilotId);
        set((state) => ({
          pilotStats: {
            ...state.pilotStats,
            [pilotId]: {
              ...current,
              career: { ...current.career, ...updates },
              updatedAt: new Date().toISOString(),
            },
          },
        }));
      },

      // Check a specific award criteria
      checkAwardCriteria: (pilotId: string, award: IAward) => {
        const stats = get().getPilotStats(pilotId);
        const currentValue = getCriteriaValue(stats, award.criteria.type);
        const threshold = award.criteria.threshold;
        const earned = currentValue >= threshold;

        return {
          award,
          earned,
          progress: calculateProgress(currentValue, threshold),
        };
      },

      // Add a notification
      addNotification: (award: IAward, pilotId: string, pilotName: string) => {
        const notification: IAwardNotification = {
          id: uuidv4(),
          award,
          pilotId,
          pilotName,
          createdAt: new Date().toISOString(),
          dismissed: false,
        };

        set((state) => ({
          notifications: [...state.notifications, notification],
        }));
      },

      // Dismiss a notification
      dismissNotification: (notificationId: string) => {
        set((state) => ({
          notifications: state.notifications.map((n) =>
            n.id === notificationId ? { ...n, dismissed: true } : n,
          ),
        }));
      },

      // Clear all notifications
      clearNotifications: () => {
        set({ notifications: [] });
      },

      // Get undismissed notifications
      getActiveNotifications: () => {
        return get().notifications.filter((n) => !n.dismissed);
      },

      // Reset survival streak
      resetSurvivalStreak: (pilotId: string) => {
        get().updateCareerStats(pilotId, {
          consecutiveSurvival: 0,
        });
      },

      // Clear error
      clearError: () => {
        set({ error: null });
      },

      // Reset all data for a pilot
      resetPilotData: (pilotId: string) => {
        set((state) => {
          const { [pilotId]: _removedStats, ...remainingStats } =
            state.pilotStats;
          return { pilotStats: remainingStats };
        });
      },
    }),
    {
      name: 'mekstation-awards',
      version: AWARD_STORE_PERSIST_VERSION,
      migrate: migrateAwardStore,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        pilotStats: state.pilotStats,
      }),
    },
  ),
);
