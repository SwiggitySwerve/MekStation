import { createCampaignRootForce } from '@/lib/campaign/campaignRootForce';
import { applyAuthoritativeStateToGuestCampaign } from '@/lib/campaign/coop/campaignMirrorProjection';
import { initializePersonnelMarket } from '@/lib/campaign/markets/personnelMarket';
import { reconcileMissionCopy } from '@/lib/campaign/missionStatusMachine';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';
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

import { appendActivity } from './campaignActivityEntries';
import {
  hydrateCampaignBattleState,
  mergeBattleOutcomeState,
} from './campaignBattleOutcomeState';
import { tradeBeforeSave } from './campaignTradeConfirmation';
import { CAMPAIGN_LEFT, whileOpen } from './campaignVisit';
import { keepUnsavedCopiesBefore } from './campaignWindowCopies';
import {
  CAMPAIGN_BLOCKED,
  hasUnsettledCampaignPersistence,
  useCampaignPersistenceStore,
  type CampaignPersistenceSaveResult,
} from './useCampaignPersistenceStore';
import { createCampaignDayActions } from './useCampaignStore.dayActions';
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
      ...(result.temporary === 'unanswered' && { unconfirmed: true }),
      ...(result.refusal
        ? {
            // The player can do nothing that lets a blocked campaign save.
            recoverable: result.refusal.code !== CAMPAIGN_BLOCKED,
            refusalCode: result.refusal.code,
          }
        : {}),
    };
  }
  return {
    committed: false,
    reason: 'campaign save conflict',
    isConflict: true,
  };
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
 * hold a force or mission the server refused. A copy that does not fit in the
 * browser storage is left out: the campaign holds them too.
 */
function initializeChildStoresFromCampaign(
  campaign: ICampaign,
  pendingSource?: CampaignPendingOutcomeSource,
) {
  const forcesStore = createForcesStore(campaign.id);
  const missionsStore = createMissionsStore(campaign.id);
  if (pendingSource === 'server' || pendingSource === 'server-only') {
    writeIfRoom(() => forcesStore.getState().clear());
    writeIfRoom(() => missionsStore.getState().clear());
  }
  campaign.forces.forEach((force) => {
    writeIfRoom(() => forcesStore.getState().addForce(force));
  });
  campaign.missions.forEach((mission) => {
    writeIfRoom(() => missionsStore.getState().addMission(mission));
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
    const campaign = {
      ...created,
      ...(setup?.preset && { activePreset: setup.preset }),
      ...(replacesId && { id: replacesId }),
    };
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
      // What the campaign before it said of its copy is not about this one.
      cachedCampaignKey: null,
      pendingWrite: null,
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
  keepUnsavedCopiesBefore(campaignId);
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
      cachedCampaignKey: null,
      pendingWrite: null,
    });
    return localId;
  };
}

/**
 * Installs a campaign that something else already keeps: the server's record,
 * or the one a refused change started from. So it is opened although its copy
 * does not fit in the browser storage.
 */
function switchCampaignAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['switchCampaign'] {
  return (campaign, pendingSource) => {
    const { forcesStore, missionsStore } = initializeChildStoresFromCampaign(
      campaign,
      pendingSource,
    );
    writeIfRoom(() =>
      set({
        ...hydrateCampaignBattleState(campaign, get(), pendingSource),
        forcesStore,
        missionsStore,
      }),
    );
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
  return (options) => {
    const { campaign } = get();
    if (!campaign) {
      return { committed: false, reason: 'no campaign loaded' };
    }
    const trade = tradeBeforeSave(options);
    if (trade)
      return trade.settled.then(() =>
        trade.current()
          ? get().saveCampaign(options)
          : { committed: false, reason: CAMPAIGN_LEFT },
      );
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
    if (updatedCampaign.coopSession) {
      return useCampaignPersistenceStore
        .getState()
        .saveCampaign(options)
        .then(commitResultFromPersistence);
    }
    return { committed: true };
  };
}

function updateCampaignAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['updateCampaign'] {
  return (updates, options) => {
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
    if (nextCampaign?.coopSession && !options?.saveWithTrade) {
      const isOpen = whileOpen();
      const persistence = useCampaignPersistenceStore;
      const { baseVersion } = persistence.getState();
      const saving = get().saveCampaign();
      const attempted = get().campaign;
      return Promise.resolve(saving).then((result) => {
        // A queued save may have lost the edit to a rollback even when the
        // server record still has the same version. Keep that record intact.
        if (
          !result.committed &&
          isOpen() &&
          get().campaign === attempted &&
          persistence.getState().baseVersion === baseVersion
        ) {
          set({ campaign });
        }
        return result;
      });
    }
    return undefined;
  };
}

function appendActivityLogEntryAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['appendActivityLogEntry'] {
  return (...entries) => {
    if (entries.length === 0) return;
    const { campaign } = get();
    let { activityLog } = get();
    for (const entry of entries) {
      const campaignId = entry.campaignId ?? campaign?.id;
      const isOpenCampaign = campaign && campaignId === campaign.id;
      activityLog = appendActivity(
        activityLog,
        isOpenCampaign
          ? {
              campaignId: campaign.id,
              campaignDate: campaign.currentDate.toISOString().slice(0, 10),
              ...entry,
            }
          : entry,
        campaignId,
      );
    }
    set({ activityLog });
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
