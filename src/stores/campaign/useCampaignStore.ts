/**
 * Campaign Store
 *
 * Owns campaign-scoped state, including the nested `useForcesStore` campaign
 * roster concern. Standalone deployment / force-builder state remains owned by
 * `src/stores/useForceStore.ts`; this store references campaign forces through
 * its nested forces store rather than duplicating that UI concern.
 */

import { create, StoreApi } from 'zustand';
import { persist } from 'zustand/middleware';

import type { ICampaignCacheKey } from '@/lib/campaign/persistence/campaignCacheKey';

import {
  subscribeToCombatOutcome,
  type ICombatOutcomeReadyEvent,
} from '@/engine/combatOutcomeBus';
import { restoreCampaignHostBase } from '@/lib/campaign/coop/campaignHostFoldStore';
import { parsePendingWrite } from '@/lib/campaign/persistence/campaignPendingWrite';
import { CAMPAIGN_STORE_PERSIST_NAME } from '@/lib/campaign/persistence/lifecycleStorage';
import { createWaitingLogPacker } from '@/lib/campaign/persistence/waitingLogs';
import { partializeFields } from '@/stores/utils/changedStateStorage';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';
import {
  isActivityLogEntry,
  type IActivityLogEntry,
} from '@/types/campaign/ActivityLog';

import type { CampaignStore } from './useCampaignStore.types';

import { hydrateCampaignBattleState } from './campaignBattleOutcomeState';
import { resetResultKeeping } from './campaignResultKeeping';
import { registerCampaignStoreAccessor } from './campaignStoreAccessor';
import { noteOpenCampaign } from './campaignVisit';
import {
  campaignWindowStorage,
  clearStoredClaim,
} from './campaignWindowCopies';
import { createCampaignStoreActions } from './useCampaignStore.actions';
import {
  enqueueCampaignOutcome,
  isCampaignLinkedOutcome,
  markCampaignBattleReviewed,
  retryCampaignOutcomeApplication,
} from './useCampaignStore.outcomes';
import {
  deserializeCampaign,
  serializeCampaign,
  type SerializedCampaignState,
} from './useCampaignStore.persistence';

/**
 * Validates a persisted cache key. A malformed one is treated as ABSENT
 * rather than repaired: a key is a claim about identity, and a
 * half-readable claim is not a weaker version of the truth.
 */
function readCampaignCacheKey(value: unknown): ICampaignCacheKey | null {
  if (typeof value !== 'object' || value === null) return null;
  const key = value as Partial<ICampaignCacheKey>;
  if (typeof key.revision !== 'number' || !Number.isFinite(key.revision)) {
    return null;
  }
  if (typeof key.instanceId !== 'string' && key.instanceId !== null) {
    return null;
  }
  return { instanceId: key.instanceId ?? null, revision: key.revision };
}

/** The store's fields that go into the browser's copy (`partialize`). */
const SAVED_FIELDS = [
  'campaign',
  'pendingBattleOutcomes',
  'processedBattleIds',
  'reviewedBattleIds',
  'activityLog',
  'cachedCampaignKey',
  'pendingWrite',
  'hostEdits',
] as const satisfies readonly (keyof CampaignStore)[];

export function createCampaignStore(): StoreApi<CampaignStore> {
  const waitingLogs = createWaitingLogPacker();
  return create<CampaignStore>()(
    persist(
      (set, get) => ({
        campaign: null,
        rehydratedCampaignId: null,
        cachedCampaignKey: null,
        // These two only describe the stored copy. The edit or the server answer
        // they note stands without them, so a full storage must not undo it.
        setCachedCampaignKey: (key) => {
          writeIfRoom(() => set({ cachedCampaignKey: key }));
        },
        pendingWrite: null,
        setPendingWrite: (marker) => {
          const written = writeIfRoom(() => set({ pendingWrite: marker }));
          const { campaign } = get();
          if (!written && marker === null && campaign)
            clearStoredClaim(campaign.id);
        },
        hostEdits: null,
        setHostEdits: (campaignId) => {
          const written = writeIfRoom(() => set({ hostEdits: campaignId }));
          const { campaign } = get();
          if (!written && campaignId === null && campaign)
            clearStoredClaim(campaign.id);
        },
        pendingBattleOutcomes: [],
        processedBattleIds: [],
        reviewedBattleIds: {},
        outcomeApplyErrors: {},
        dayAdvanceInFlight: false,
        forcesStore: null,
        missionsStore: null,
        activityLog: [],
        ...createCampaignStoreActions(set, get),
        getCampaign: () => get().campaign,
        getForcesStore: () => get().forcesStore,
        getMissionsStore: () => get().missionsStore,
        enqueueOutcome: (outcome) => enqueueCampaignOutcome(get, set, outcome),
        getPendingOutcomes: () => get().pendingBattleOutcomes,
        getPendingOutcomeCount: () => get().pendingBattleOutcomes.length,
        getProcessedBattleIds: () => get().processedBattleIds,
        reviewReady: (matchId) => {
          if (!matchId) return false;
          return get().pendingBattleOutcomes.some((o) => o.matchId === matchId);
        },
        markBattleReviewed: (matchId) =>
          markCampaignBattleReviewed(get, set, matchId),
        getOutcomeApplyErrors: () => get().outcomeApplyErrors,
        retryOutcomeApplication: (matchId) =>
          retryCampaignOutcomeApplication(get, set, matchId),
      }),
      {
        name: CAMPAIGN_STORE_PERSIST_NAME,
        storage: campaignWindowStorage(),
        partialize: partializeFields(SAVED_FIELDS, (state) => {
          if (!state.campaign) {
            waitingLogs.pack([]);
            return { campaign: null, activityLog: state.activityLog };
          }
          const campaign = serializeCampaign(
            state.campaign,
            state.pendingBattleOutcomes,
            state.processedBattleIds,
            state.reviewedBattleIds,
          );
          return {
            campaign: {
              ...campaign,
              pendingBattleOutcomes: waitingLogs.pack(
                campaign.pendingBattleOutcomes,
              ),
            },
            activityLog: state.activityLog,
            // They describe this copy, so they are stored with it.
            cachedCampaignKey: state.cachedCampaignKey,
            pendingWrite: state.pendingWrite,
            ...(state.hostEdits !== null && { hostEdits: state.hostEdits }),
          };
        }),
        merge: (persisted: unknown, current) => {
          const persistedData = persisted as {
            campaign?: SerializedCampaignState | null;
            activityLog?: IActivityLogEntry[];
            cachedCampaignKey?: ICampaignCacheKey | null;
            pendingWrite?: unknown;
            hostEdits?: unknown;
            hostBase?: unknown;
          };
          const cachedCampaignKey = readCampaignCacheKey(
            persistedData?.cachedCampaignKey,
          );
          const pendingWrite = parsePendingWrite(persistedData?.pendingWrite);
          const activityLog = Array.isArray(persistedData?.activityLog)
            ? persistedData.activityLog.filter(isActivityLogEntry)
            : [];
          if (!persistedData?.campaign) {
            return {
              ...current,
              campaign: null,
              pendingBattleOutcomes: [],
              processedBattleIds: [],
              reviewedBattleIds: {},
              outcomeApplyErrors: {},
              rehydratedCampaignId: null,
              cachedCampaignKey: null,
              pendingWrite: null,
              hostEdits: null,
              forcesStore: null,
              missionsStore: null,
              activityLog,
            };
          }
          const serialized = persistedData.campaign;
          waitingLogs.noteStored(serialized.pendingBattleOutcomes);
          const campaign = deserializeCampaign(serialized);
          restoreCampaignHostBase(
            campaign,
            persistedData.hostBase,
            cachedCampaignKey !== null,
          );
          return {
            ...current,
            ...hydrateCampaignBattleState(campaign, current),
            rehydratedCampaignId: campaign.id,
            cachedCampaignKey,
            pendingWrite,
            hostEdits:
              persistedData.hostEdits === campaign.id ? campaign.id : null,
            forcesStore: null,
            missionsStore: null,
            activityLog,
          };
        },
      },
    ),
  );
}

let campaignStoreInstance: StoreApi<CampaignStore> | null = null;
let busUnsubscribe: (() => void) | null = null;

export function useCampaignStore(): StoreApi<CampaignStore> {
  if (!campaignStoreInstance) {
    campaignStoreInstance = createCampaignStore();
    campaignStoreInstance.subscribe(noteOpenCampaign);
    busUnsubscribe = subscribeToCombatOutcome(
      (event: ICombatOutcomeReadyEvent) => {
        const store = campaignStoreInstance;
        if (!store) return;
        if (!isCampaignLinkedOutcome(event.outcome)) return;
        // Thrown, so the publisher keeps the result for its own campaign.
        if (
          event.campaignId &&
          event.campaignId !== store.getState().campaign?.id
        )
          throw new Error('The campaign of this battle is not open');
        store.getState().enqueueOutcome(event.outcome);
      },
    );
  }
  return campaignStoreInstance;
}

export function resetCampaignStore(): void {
  if (busUnsubscribe) {
    busUnsubscribe();
    busUnsubscribe = null;
  }
  campaignStoreInstance = null;
  resetResultKeeping();
}

registerCampaignStoreAccessor(useCampaignStore);
