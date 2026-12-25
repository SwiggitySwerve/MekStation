import { create } from 'zustand';
/**
 * Campaign Roster Store
 *
 * Per `canonicalize-unit-combat-state` PR-B: this store now holds only
 * the thin display projection (`IRosterUnitProjection`) for each unit.
 * Damage state, destroyed components, ammo, and end-of-battle heat live
 * on the canonical `ICampaign.unitCombatStates[unitId]` map owned by
 * `useCampaignStore`. UI consumers needing damage values SHALL read
 * canonical state via a `useShallow` selector — see
 * `RosterStateCards.tsx` and `CampaignDashboardPage.sections.tsx` for
 * the reference pattern.
 *
 * Sits alongside the main campaign store and manages the gameplay loop:
 * - Unit roster identity + display readiness (this store)
 * - Combat state (canonical, on `useCampaignStore.campaign.unitCombatStates`)
 * - Mission history with outcomes (this store)
 *
 * Decomposition note: the type surface lives in
 * `campaignRosterStore.types.ts` and the pure helper functions in
 * `campaignRosterStore.helpers.ts` — this module keeps only the Zustand
 * store definition. Public names (`useCampaignRosterStore`,
 * `UnitReadiness`, `ICampaignMissionRecord`, `CampaignRosterStore`)
 * are re-exported here so importers are unaffected.
 *
 * @see packages/engine/src/types/campaign/RosterUnitProjection.ts
 * @see ./campaignRosterStore.types.ts
 * @see ./campaignRosterStore.helpers.ts
 */
import {
  persist,
  createJSONStorage,
  type StorageValue,
} from 'zustand/middleware';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { reviveRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import {
  joinCrew,
  seatPilot,
  unseatPilot,
} from '@/lib/campaign/personnel/pilotSeats';
import { normalizeRosterPilotDeparture } from '@/lib/campaign/personnel/statusRules';
import { settleCrews } from '@/lib/campaign/personnel/vehicleCrew';
import { selectUnitReadiness } from '@/lib/campaign/readiness/selectUnitReadiness';
import { backfillLegacyRosterUnitRefs } from '@/lib/campaign/wizard/legacyRosterUnitBackfill';
import {
  CAMPAIGN_ROSTER_STORE_NAME,
  CAMPAIGN_ROSTER_STORE_VERSION,
} from '@/services/persistence/browserStoreNames';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import type {
  CampaignRosterState,
  CampaignRosterStore,
  ICampaignMissionRecord,
} from './campaignRosterStore.types';

import { forgetLapsedCommanders } from './campaignLapsedCommanders';
import { generateId } from './campaignRosterStore.helpers';
import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { rosterWindowStorage } from './campaignWindowCopies';

// Re-export the public type surface so existing importers
// (`GameSessionPage.states.tsx`, `CampaignDashboardPage.utils.ts`, etc.)
// keep resolving `UnitReadiness` / `ICampaignMissionRecord` /
// `CampaignRosterStore` from this module.
export type { UnitReadiness } from './campaignRosterStore.types';

// =============================================================================
// Store
// =============================================================================

export const useCampaignRosterStore = create<CampaignRosterStore>()(
  persist(
    (set, get) => ({
      // Initial state
      campaignId: null,
      units: [],
      pilots: [],
      missions: [],
      activeMissionId: null,
      missionCount: 0,

      // ===================================================================
      // Roster Management
      // ===================================================================

      initRoster: (campaignId) => {
        set({
          campaignId,
          units: [],
          pilots: [],
          missions: [],
          activeMissionId: null,
          missionCount: 0,
        });
      },

      addUnit: (unit) => {
        set((state) => ({
          units: [...state.units, unit],
        }));
      },

      replaceUnitsForCampaign: (campaignId, units) => {
        if (
          get().campaignId !== campaignId ||
          new Set(units.map((unit) => unit.unitId)).size !== units.length
        )
          return false;
        set({ units });
        return true;
      },

      replacePilotsForCampaign: (campaignId, pilots) => {
        if (
          get().campaignId !== campaignId ||
          new Set(pilots.map((pilot) => pilot.pilotId)).size !== pilots.length
        )
          return false;
        set({ pilots });
        return true;
      },

      removeUnit: (unitId) => {
        set((state) => ({
          units: state.units.filter((u) => u.unitId !== unitId),
        }));
      },

      addPilot: (pilot) => {
        set((state) => ({
          pilots: [...state.pilots, pilot],
        }));
      },

      removePilot: (pilotId) => {
        set((state) => ({
          pilots: state.pilots.filter((p) => p.pilotId !== pilotId),
        }));
        forgetLapsedCommanders(get());
      },

      applyPilotPatches: (patches) => {
        if (patches.size === 0) return;
        // A vehicle's crew member who died or left gives up the seat.
        set((state) => {
          const { units, pilots } = settleCrews({
            units: state.units,
            pilots: state.pilots.map((p) => {
              const patch = patches.get(p.pilotId);
              return patch ? { ...p, ...patch } : p;
            }),
          });
          return { units: units as typeof state.units, pilots: [...pilots] };
        });
        forgetLapsedCommanders(get());
      },

      joinCrew: (unitId, pilotId) => {
        set((state) => joinCrew(state, unitId, pilotId));
        forgetLapsedCommanders(get());
      },

      assignPilot: (unitId, pilotId) => {
        set((state) => seatPilot(state, unitId, pilotId));
        forgetLapsedCommanders(get());
      },

      unassignPilot: (pilotId) => {
        set((state) => unseatPilot(state, pilotId));
        forgetLapsedCommanders(get());
      },

      // ===================================================================
      // Readiness
      // ===================================================================

      getUnitReadiness: (unitId) => {
        const unit = get().units.find((u) => u.unitId === unitId);
        if (!unit) return 'Destroyed';
        const campaign = getCampaignStoreForRoster()?.getState().campaign;
        return selectUnitReadiness({ unit, campaign, pilots: get().pilots })
          .readiness;
      },

      getUnitsWithReadiness: () => {
        const campaign = getCampaignStoreForRoster()?.getState().campaign;
        return get().units.map(
          (unit) =>
            selectUnitReadiness({ unit, campaign, pilots: get().pilots }).unit,
        );
      },

      getDeployableUnits: () => {
        const campaign = getCampaignStoreForRoster()?.getState().campaign;
        return get()
          .units.map((unit) =>
            selectUnitReadiness({ unit, campaign, pilots: get().pilots }),
          )
          .filter((entry) => entry.status !== 'blocked')
          .map((entry) => entry.unit);
      },

      // ===================================================================
      // Mission Management
      // ===================================================================

      createMission: (
        name,
        deployedUnitIds,
        encounterId,
        suppliedMissionId,
      ) => {
        const missionId = suppliedMissionId ?? `mission-${generateId()}`;
        const { campaignId, missionCount } = get();

        const mission: ICampaignMissionRecord = {
          id: missionId,
          missionNumber: missionCount + 1,
          name,
          result: 'pending',
          encounterId,
          campaignId: campaignId ?? '',
          deployedUnitIds,
        };

        set((state) => ({
          missions: [...state.missions, mission],
          activeMissionId: missionId,
          missionCount: state.missionCount + 1,
        }));

        return missionId;
      },

      completeMission: (missionId, result, gameSessionId, turnsPlayed) => {
        // Update mission record
        set((state) => ({
          missions: state.missions.map((m) =>
            m.id === missionId
              ? {
                  ...m,
                  result,
                  gameSessionId,
                  turnsPlayed,
                  completedAt: new Date().toISOString(),
                }
              : m,
          ),
          activeMissionId: null,
        }));
      },

      getMissionHistory: () => {
        return get().missions;
      },

      getActiveMission: () => {
        const { missions, activeMissionId } = get();
        if (!activeMissionId) return null;
        return missions.find((m) => m.id === activeMissionId) ?? null;
      },

      setActiveMission: (missionId) => {
        set({ activeMissionId: missionId });
      },

      reset: () => {
        set({
          campaignId: null,
          units: [],
          pilots: [],
          missions: [],
          activeMissionId: null,
          missionCount: 0,
        });
      },
    }),
    {
      name: CAMPAIGN_ROSTER_STORE_NAME,
      storage: createJSONStorage(() => rosterWindowStorage),
      // Version 3 backfills legacy placeholder roster units with canonical
      // representative refs. Version 2 added required `primaryRole` and
      // `rankIndex` fields. Existing v0/v1 entries get defaulted on load:
      // primaryRole=PILOT (the historical implicit default) and rankIndex=0
      // (matches the old hardcoded bridge value, so behavior is preserved
      // until the user sets a real rank).
      version: CAMPAIGN_ROSTER_STORE_VERSION,
      // Merge runs for current-version saves too; a version migration alone
      // would leave existing v3 Active departures unchanged. The stored copy
      // is JSON, so a pilot's salary comes back as a number until revived.
      merge: (persistedState, currentState) => {
        const state = persistedState as
          | Partial<CampaignRosterState>
          | undefined;
        return {
          ...currentState,
          ...state,
          pilots: (state?.pilots ?? currentState.pilots).map((pilot) =>
            normalizeRosterPilotDeparture(reviveRosterEntry(pilot)),
          ),
        };
      },
      migrate: (persistedState, version) => {
        if (!persistedState) return persistedState;
        const state = persistedState as Partial<CampaignRosterState>;
        const upgradedPilots =
          version >= 2
            ? state.pilots
            : ((state.pilots ?? []).map((entry) => ({
                ...entry,
                primaryRole: entry.primaryRole ?? CampaignPersonnelRole.PILOT,
                rankIndex: entry.rankIndex ?? 0,
              })) as ICampaignRosterEntry[]);
        return {
          ...state,
          pilots: upgradedPilots ?? [],
          units: backfillLegacyRosterUnitRefs(state.units ?? [], {
            campaignId: state.campaignId ?? undefined,
            source: `campaign-roster-store-v${version}-migration`,
          }),
        } as StorageValue<CampaignRosterStore>['state'];
      },
    },
  ),
);
