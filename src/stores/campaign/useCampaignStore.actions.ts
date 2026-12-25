import { createCampaignRootForce } from '@/lib/campaign/campaignRootForce';
import { applyAuthoritativeStateToGuestCampaign } from '@/lib/campaign/coop/campaignMirrorProjection';
import { initializePersonnelMarket } from '@/lib/campaign/markets/personnelMarket';
import { reconcileMissionCopy } from '@/lib/campaign/missionStatusMachine';
import {
  ACTIVITY_LOG_MAX_ENTRIES,
  type IActivityLogEntry,
} from '@/types/campaign/ActivityLog';
import {
  ICampaign,
  createCampaign as createCampaignEntity,
} from '@/types/campaign/Campaign';
import {
  createGuestCoopSession,
  type ICoopSession,
} from '@/types/campaign/CoopSession';
import { IForce } from '@/types/campaign/Force';

import type { CampaignPendingOutcomeSource } from './campaignBattleOutcomeState';
import type {
  CampaignCommitResult,
  CampaignGet,
  CampaignSet,
  CampaignStore,
  ICreateCampaignSetup,
  IGuestMirrorSnapshot,
} from './useCampaignStore.types';

import {
  hydrateCampaignBattleState,
  mergeBattleOutcomeState,
} from './campaignBattleOutcomeState';
import {
  hasUnsettledCampaignPersistence,
  useCampaignPersistenceStore,
  type CampaignPersistenceSaveResult,
} from './useCampaignPersistenceStore';
import { createCampaignDayActions } from './useCampaignStore.dayActions';
import { persistCampaignRecord } from './useCampaignStore.persistence';
import { createCampaignSalvageActions } from './useCampaignStore.salvageActions';
import { createForcesStore } from './useForcesStore';
import { createMissionsStore } from './useMissionsStore';

function commitResultFromPersistence(
  result: CampaignPersistenceSaveResult,
): CampaignCommitResult {
  if (result.status === 'saved' || result.status === 'skipped') {
    return { committed: true };
  }
  if (result.status === 'error') {
    return {
      committed: false,
      reason: result.errorMessage,
      ...(result.refusal ? { recoverable: true } : {}),
    };
  }
  return { committed: false, reason: 'campaign save conflict' };
}

function createRootForce(rootForceId: string, name: string): IForce {
  return createCampaignRootForce({
    id: rootForceId,
    name,
    unitIds: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

function initializeChildStores(campaignId: string, rootForce: IForce) {
  const forcesStore = createForcesStore(campaignId);
  const missionsStore = createMissionsStore(campaignId);
  forcesStore.getState().addForce(rootForce);
  return { forcesStore, missionsStore };
}

/**
 * The campaign's forces and missions as stores, added to what this browser
 * stored for it. A server install replaces that instead: the browser's copy can
 * hold a force or mission the server refused.
 */
function initializeChildStoresFromCampaign(
  campaign: ICampaign,
  pendingSource?: CampaignPendingOutcomeSource,
) {
  const forcesStore = createForcesStore(campaign.id);
  const missionsStore = createMissionsStore(campaign.id);
  if (pendingSource === 'server') {
    forcesStore.getState().clear();
    missionsStore.getState().clear();
  }
  campaign.forces.forEach((force) => {
    forcesStore.getState().addForce(force);
  });
  campaign.missions.forEach((mission) => {
    missionsStore.getState().addMission(mission);
  });
  return { forcesStore, missionsStore };
}

function withRootForce(
  campaign: ICampaign,
  rootForce: IForce,
  coopSession?: ICoopSession,
): ICampaign {
  return {
    ...campaign,
    forces: new Map([[rootForce.id, rootForce]]),
    coopSession,
  };
}

function createCampaignAction(
  set: CampaignSet,
): CampaignStore['createCampaign'] {
  return (name, factionId, options, setup?: ICreateCampaignSetup) => {
    const created = createCampaignEntity(
      name,
      factionId,
      options,
      setup?.campaignType,
      setup?.startDate,
    );
    const replacesId = setup?.replacesId;
    const campaign = replacesId ? { ...created, id: replacesId } : created;
    if (replacesId) {
      createForcesStore(replacesId).getState().clear();
      createMissionsStore(replacesId).getState().clear();
    } else resetPersistenceForCreatedCampaign(campaign.id);
    const rootForce = createRootForce(campaign.rootForceId, name);
    const { forcesStore, missionsStore } = initializeChildStores(
      campaign.id,
      rootForce,
    );
    set({
      ...hydrateCampaignBattleState(
        initializePersonnelMarket(
          withRootForce(campaign, rootForce, setup?.coopSession),
        ),
      ),
      forcesStore,
      missionsStore,
    });
    return campaign.id;
  };
}

function resetPersistenceForCreatedCampaign(campaignId: string): void {
  // Resetting would discard the previous campaign's pending work and save token.
  if (hasUnsettledCampaignPersistence()) {
    throw new Error(
      'Your current campaign is still saving. Try again in a moment.',
    );
  }
  useCampaignPersistenceStore.getState().reset();
  useCampaignPersistenceStore.getState().initializeCreatedCampaign(campaignId);
}

function createGuestMirrorCampaignAction(
  set: CampaignSet,
): CampaignStore['createGuestMirrorCampaign'] {
  return (hostMatchId: string, snapshot: IGuestMirrorSnapshot) => {
    const campaign = createCampaignEntity(
      snapshot.campaignName,
      snapshot.factionId,
    );
    const rootForce = createRootForce(
      campaign.rootForceId,
      snapshot.campaignName,
    );
    const localId = snapshot.campaignId || campaign.id;
    resetPersistenceForCreatedCampaign(localId);
    const { forcesStore, missionsStore } = initializeChildStores(
      localId,
      rootForce,
    );
    const guestSession = createGuestCoopSession(hostMatchId, snapshot.roomCode);
    const mirror = withRootForce(
      { ...campaign, id: localId },
      rootForce,
      guestSession,
    );
    set({
      ...hydrateCampaignBattleState(
        snapshot.authoritativeState
          ? applyAuthoritativeStateToGuestCampaign(
              mirror,
              snapshot.authoritativeState,
            )
          : mirror,
      ),
      forcesStore,
      missionsStore,
    });
    return localId;
  };
}

function switchCampaignAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['switchCampaign'] {
  return (campaign, pendingSource) => {
    const { forcesStore, missionsStore } = initializeChildStoresFromCampaign(
      campaign,
      pendingSource,
    );
    set({
      ...hydrateCampaignBattleState(campaign, get(), pendingSource),
      forcesStore,
      missionsStore,
    });
  };
}

function collectCampaignForcesAndMissions(
  get: CampaignGet,
  campaign: ICampaign,
) {
  const { forcesStore, missionsStore } = get();
  const forces = forcesStore
    ? new Map(
        forcesStore
          .getState()
          .getAllForces()
          .map((f) => [f.id, f]),
      )
    : campaign.forces;
  // `campaign.missions` can be ahead of the child store (a retried or
  // manually applied battle settles it there only); never save the stale copy.
  const missions = missionsStore
    ? new Map(
        missionsStore
          .getState()
          .getAllMissions()
          .map((m) => [
            m.id,
            reconcileMissionCopy(m, campaign.missions.get(m.id)),
          ]),
      )
    : campaign.missions;
  if (missionsStore) {
    missions.forEach((mission) => {
      if (missionsStore.getState().getMission(mission.id) !== mission) {
        missionsStore.getState().addMission(mission);
      }
    });
  }
  return { forces, missions };
}

function saveCampaignAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['saveCampaign'] {
  return () => {
    const {
      campaign,
      pendingBattleOutcomes,
      processedBattleIds,
      reviewedBattleIds,
    } = get();
    if (!campaign) {
      return { committed: false, reason: 'no campaign loaded' };
    }
    const { forces, missions } = collectCampaignForcesAndMissions(
      get,
      campaign,
    );
    const battleState = mergeBattleOutcomeState(campaign, get());
    const updatedCampaign: ICampaign = {
      ...campaign,
      ...battleState,
      forces,
      missions,
      updatedAt: new Date().toISOString(),
    };
    set({ campaign: updatedCampaign, ...battleState });
    persistCampaignRecord(
      updatedCampaign,
      pendingBattleOutcomes,
      processedBattleIds,
      reviewedBattleIds,
    );
    if (updatedCampaign.coopSession) {
      return useCampaignPersistenceStore
        .getState()
        .saveCampaign()
        .then(commitResultFromPersistence);
    }
    return { committed: true };
  };
}

function updateCampaignAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['updateCampaign'] {
  return (updates) => {
    const { campaign } = get();
    if (!campaign) {
      return;
    }
    set({
      campaign: {
        ...campaign,
        ...updates,
        updatedAt: new Date().toISOString(),
      },
    });
    const nextCampaign = get().campaign;
    if (nextCampaign?.coopSession) {
      return Promise.resolve(get().saveCampaign()).then((result) => {
        if (!result.committed) {
          set({ campaign });
        }
      });
    }
    return undefined;
  };
}

function appendActivityLogEntryAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['appendActivityLogEntry'] {
  return (...entries: readonly IActivityLogEntry[]) => {
    if (entries.length === 0) return;
    const { activityLog, campaign } = get();
    // A Map keeps an id where it first stood; deleting it first moves it last.
    const byId = new Map(activityLog.map((entry) => [entry.id, entry]));
    for (const entry of entries) {
      const isOpenCampaign =
        campaign && (entry.campaignId ?? campaign.id) === campaign.id;
      byId.delete(entry.id);
      byId.set(
        entry.id,
        isOpenCampaign
          ? {
              campaignId: campaign.id,
              campaignDate: campaign.currentDate.toISOString().slice(0, 10),
              ...entry,
            }
          : entry,
      );
    }
    set({ activityLog: [...byId.values()].slice(-ACTIVITY_LOG_MAX_ENTRIES) });
  };
}

export function createCampaignStoreActions(
  set: CampaignSet,
  get: CampaignGet,
): Pick<
  CampaignStore,
  | 'createCampaign'
  | 'createGuestMirrorCampaign'
  | 'switchCampaign'
  | 'saveCampaign'
  | 'advanceDay'
  | 'advanceDays'
  | 'jumpTime'
  | 'updateCampaign'
  | 'commitRosterChange'
  | 'commitRosterEnrollment'
  | 'appendActivityLogEntry'
  | 'previewTravelToSystem'
  | 'travelToSystem'
> {
  return {
    createCampaign: createCampaignAction(set),
    createGuestMirrorCampaign: createGuestMirrorCampaignAction(set),
    switchCampaign: switchCampaignAction(set, get),
    saveCampaign: saveCampaignAction(set, get),
    ...createCampaignDayActions(set, get),
    updateCampaign: updateCampaignAction(set, get),
    ...createCampaignSalvageActions(set, get),
    appendActivityLogEntry: appendActivityLogEntryAction(set, get),
  };
}
