/** The roster as shown; damage lives in the campaign's `unitCombatStates`. */
import { create } from 'zustand';
import {
  persist,
  createJSONStorage,
  type StorageValue,
} from 'zustand/middleware';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { reviveRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import {
  joinCrew,
  reseatCrew,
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

/** The roster's fields with nothing in them, in fresh arrays. */
const emptyRoster = () => ({
  units: [],
  pilots: [],
  missions: [],
  activeMissionId: null,
  missionCount: 0,
});

// =============================================================================
// Store
// =============================================================================

export const useCampaignRosterStore = create<CampaignRosterStore>()(
  persist(
    (set, get) => ({
      campaignId: null,
      ...emptyRoster(),

      // ===================================================================
      // Roster Management
      // ===================================================================

      initRoster: (campaignId) => {
        set({ campaignId, ...emptyRoster() });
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

      addPilot: (pilot) => {
        set((state) => ({
          pilots: [...state.pilots, pilot],
        }));
      },

      applyPilotPatches: (patches) => {
        if (patches.size === 0) return;
        // A crew member who died or left gives up the seat.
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

      reseatCrew: (unitId, crew) => {
        set(({ units }) => ({ units: reseatCrew(units, unitId, crew) }));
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

      completeMission: (missionId, result, gameSessionId) => {
        // Update mission record
        set((state) => ({
          missions: state.missions.map((m) =>
            m.id === missionId
              ? {
                  ...m,
                  result,
                  gameSessionId,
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

      reset: () => {
        set({ campaignId: null, ...emptyRoster() });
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
