/** The campaign's missions, stored per campaign in localStorage. */

import { create, StoreApi } from 'zustand';
import { persist } from 'zustand/middleware';

import { rehydrateMissionMap } from '@/lib/campaign/persistence/missionSerialization';
import {
  changedStateStorage,
  partializeFields,
} from '@/stores/utils/changedStateStorage';
import { IMission } from '@/types/campaign/Mission';
import { IScenario } from '@/types/campaign/Scenario';

// =============================================================================
// Store State
// =============================================================================

interface MissionsState {
  /** All missions in the campaign, keyed by mission ID */
  missions: Map<string, IMission>;
  /** All scenarios in the campaign, keyed by scenario ID */
  scenarios: Map<string, IScenario>;
}

interface MissionsActions {
  // ===== Mission CRUD Operations =====

  /** Add a mission, or replace the one with its id. */
  addMission: (mission: IMission) => void;
  /** Get a mission by ID */
  getMission: (id: string) => IMission | undefined;
  /** Get all missions */
  getAllMissions: () => IMission[];
  /** Clear all missions */
  clear: () => void;
}

export type MissionsStore = MissionsState & MissionsActions;

// =============================================================================
// Store Factory
// =============================================================================

export function createMissionsStore(
  campaignId: string,
): StoreApi<MissionsStore> {
  return create<MissionsStore>()(
    persist(
      (set, get) => ({
        // Initial state
        missions: new Map(),
        scenarios: new Map(),

        // =================================================================
        // Mission CRUD Operations
        // =================================================================

        addMission: (mission) =>
          set((state) => {
            if (state.missions.get(mission.id) === mission) return state;
            const newMap = new Map(state.missions);
            newMap.set(mission.id, mission);
            return { missions: newMap };
          }),

        getMission: (id) => get().missions.get(id),

        getAllMissions: () => Array.from(get().missions.values()),

        clear: () => set({ missions: new Map() }),
      }),
      {
        name: `missions-${campaignId}`,
        storage: changedStateStorage(),
        // Handle Map serialization: Map -> Array of entries for storage
        partialize: partializeFields(
          ['missions', 'scenarios'],
          ({ missions, scenarios }) => ({
            missions: Array.from(missions.entries()),
            scenarios: Array.from(scenarios.entries()),
          }),
        ),
        // Handle Map deserialization: Array of entries -> Map
        merge: (persisted: unknown, current) => {
          const persistedData = persisted as {
            missions?: [string, IMission][];
            scenarios?: [string, IScenario][];
          };
          return {
            ...current,
            missions: rehydrateMissionMap(persistedData?.missions),
            scenarios: new Map(persistedData?.scenarios || []),
          };
        },
      },
    ),
  );
}
