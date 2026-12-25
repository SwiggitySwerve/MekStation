import type { StoreApi } from 'zustand';

import type { ICampaignCacheKey } from '@/lib/campaign/persistence/campaignCacheKey';
import type { IPendingWrite } from '@/lib/campaign/persistence/campaignPendingWrite';
import type { PilotWriteCampaign } from '@/lib/campaign/personnel/campaignPilotRecords';
import type { ICampaign } from '@/types/campaign/Campaign';

import { writeIfRoom } from '@/stores/utils/clientSafeStorage';

import type { CampaignPendingOutcomeSource } from './campaignBattleOutcomeState';
import type { ForcesStore } from './useForcesStore';
import type { MissionsStore } from './useMissionsStore';

interface CampaignStoreForRosterState {
  campaign: ICampaign | null;
  /** A day is being advanced; optional for test doubles. */
  dayAdvanceInFlight?: boolean;
  /**
   * Id of a campaign that entered the store by storage rehydration. The
   * persistence store reads it to tell a legacy browser copy from a
   * campaign created this session; optional so existing test doubles of
   * this accessor keep satisfying the shape.
   */
  rehydratedCampaignId?: string | null;
  /** Identity of the persisted copy (task 1.3); optional for test doubles. */
  cachedCampaignKey?: ICampaignCacheKey | null;
  setCachedCampaignKey?: (key: ICampaignCacheKey | null) => void;
  /** The unsaved-edit marker (`campaignPendingWrite`); optional for test doubles. */
  pendingWrite?: IPendingWrite | null;
  setPendingWrite?: (marker: IPendingWrite | null) => void;
  /** The battle results it holds; optional for test doubles. */
  pendingBattleOutcomes?: ICampaign['pendingBattleOutcomes'];
  processedBattleIds?: ICampaign['processedBattleIds'];
  updateCampaign: (updates: Partial<ICampaign>) => void;
  switchCampaign: (
    campaign: ICampaign,
    pendingSource?: CampaignPendingOutcomeSource,
  ) => void;
  getMissionsStore?: () => StoreApi<MissionsStore> | null;
  getForcesStore?: () => StoreApi<ForcesStore> | null;
}

type CampaignStoreForRoster = StoreApi<CampaignStoreForRosterState> & {
  /** Zustand's persist API; optional for test doubles. */
  persist?: { rehydrate: () => Promise<void> | void };
};

let getCampaignStore: (() => CampaignStoreForRoster) | null = null;

export function registerCampaignStoreAccessor(
  accessor: () => CampaignStoreForRoster,
): void {
  getCampaignStore = accessor;
}

export function getCampaignStoreForRoster(): CampaignStoreForRoster | null {
  return getCampaignStore?.() ?? null;
}

/** What a write to a pilot tells the server about the open campaign. */
export function pilotWriteCampaign(): PilotWriteCampaign | null {
  const campaign = getCampaignStoreForRoster()?.getState().campaign;
  return campaign
    ? {
        campaignId: campaign.id,
        corrections: campaign.battleCorrections?.length ?? 0,
      }
    : null;
}

// Zustand subscriptions run synchronously inside switchCampaign. Keep the cause
// scoped to that one store installation; it is neither persisted nor an edit.
// `campaign` pins a projection's window to the one object it installs, so an
// edit a subscriber makes inside the window is still an edit; null is
// switchCampaign's whole call.
let serverInstall: {
  readonly store: object;
  readonly campaign: ICampaign | null;
} | null = null;

export function isInstallingServerCampaign(
  store: object,
  next?: ICampaign | null,
): boolean {
  if (serverInstall === null || serverInstall.store !== store) return false;
  return serverInstall.campaign === null || serverInstall.campaign === next;
}

/**
 * Runs one store installation whose changes are the server's, not edits. The
 * server has them, so a full browser storage does not stop it.
 */
function duringServerInstall(
  store: object,
  campaign: ICampaign | null,
  install: () => void,
): void {
  const previous = serverInstall;
  serverInstall = { store, campaign };
  try {
    writeIfRoom(install);
  } finally {
    serverInstall = previous;
  }
}

/** Install an authoritative row without making the dirty bridge treat it as an edit. */
export function installServerCampaign(
  campaign: ICampaign,
  source: 'server' | 'server-only' = 'server',
): void {
  const store = getCampaignStoreForRoster();
  if (!store) return;
  duringServerInstall(store, null, () =>
    store.getState().switchCampaign(campaign, source),
  );
}

/** Read the stored campaign back into the store, without that being an edit. */
export function rehydrateStoredCampaign(): void {
  const store = getCampaignStoreForRoster();
  if (!store) return;
  duringServerInstall(store, null, () => {
    void store.persist?.rehydrate();
  });
}

/**
 * Install server state projected onto the live campaign (a co-op host's
 * fold of a baseline or checkpoint) without the dirty bridge reading it as
 * an edit. Only `campaign` itself is exempt: an edit already pending stays
 * dirty, and one made inside the window is a different object.
 */
export function installProjectedServerCampaign<
  S extends { campaign: ICampaign | null },
>(store: StoreApi<S>, campaign: ICampaign): void {
  duringServerInstall(store, campaign, () =>
    store.setState({ campaign } as Partial<S>),
  );
}

/** Installs the open campaign with the waiting results the server has. */
export function installWaitingResults(campaign: ICampaign): void {
  const store = getCampaignStoreForRoster();
  if (!store) return;
  const { pendingBattleOutcomes } = campaign;
  duringServerInstall(store, campaign, () =>
    store.setState({ campaign, pendingBattleOutcomes }),
  );
}
