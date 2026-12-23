/**
 * Award Store
 *
 * Zustand store for award notifications (UI state).
 *
 * Earned awards are not kept here: the pilot vault (`IPilot.awards` in
 * `usePilotStore`, persisted through `/api/pilots`) is the one award record.
 * Neither are pilot stats: they derive from the vault's battle records
 * (`derivePilotStats` over `IPilot.battleRecords`).
 *
 * @spec openspec/specs/awards/spec.md
 */

import { v4 as uuidv4 } from 'uuid';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import {
  AWARD_STORE_PERSIST_NAME,
  AWARD_STORE_PERSIST_VERSION,
} from '@/services/persistence/browserStoreNames';
import { IAward, IAwardNotification } from '@/types/award';

// =============================================================================
// Store State
// =============================================================================

interface AwardStoreState {
  /** Active notifications */
  notifications: IAwardNotification[];
}

interface AwardStoreActions {
  /** Add a notification */
  addNotification: (award: IAward, pilotId: string, pilotName: string) => void;
  /** Dismiss a notification */
  dismissNotification: (notificationId: string) => void;
  /** Clear all notifications */
  clearNotifications: () => void;
  /** Get undismissed notifications */
  getActiveNotifications: () => IAwardNotification[];
}

type AwardStore = AwardStoreState & AwardStoreActions;

/**
 * Version 1 dropped `pilotAwards`: awards moved to the pilot vault. Version 2
 * dropped `pilotStats`: stats derive from the vault's battle records. Nothing
 * in production ever wrote either, so an older blob loses no real data.
 * Notifications are not persisted.
 */

function migrateAwardStore(): Record<string, never> {
  return {};
}

// =============================================================================
// Store Implementation
// =============================================================================

export const useAwardStore = create<AwardStore>()(
  persist(
    (set, get) => ({
      // State
      notifications: [],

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
    }),
    {
      name: AWARD_STORE_PERSIST_NAME,
      version: AWARD_STORE_PERSIST_VERSION,
      migrate: migrateAwardStore,
      storage: createJSONStorage(() => localStorage),
      partialize: () => ({}),
    },
  ),
);
