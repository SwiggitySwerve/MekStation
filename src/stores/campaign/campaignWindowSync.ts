/**
 * Keeps each open campaign up to date across windows and devices.
 *
 * A newer server row prompts a guarded read when the page is clean. A
 * same-browser announcement can also prompt a dirty solo page to save its
 * edits, with the save card handling any conflict. See campaignChanges.RULES.md.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { toast } from '@/components/shared/Toast';
import { heldHostSession } from '@/lib/campaign/coop/hostSessionHandover';
import { CAMPAIGN_DAMAGED_HEADER } from '@/types/campaign/CampaignRepair';
import {
  getCoopMatchId,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

import {
  campaignChangesSupported,
  listenForCampaignChanges,
  offersCampaignChanges,
  type ICampaignCursor,
} from './campaignChanges';
import { useCampaignDamageStore } from './campaignRepair';
import {
  announceCampaignSave,
  onCampaignSavedElsewhere,
  type ICampaignSaveAnnouncement,
} from './campaignSaveAnnouncements';
import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { whileOpen } from './campaignVisit';
import {
  checkPendingCampaignWrite,
  matchesCampaignWriteSource,
} from './campaignWriteReceipt';
import {
  coopRecordAuthHeaders,
  fetchCampaignRecord,
  useCampaignPersistenceStore,
} from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/** Nothing here would be lost by reading the campaign again. */
function canReadAgain(): boolean {
  const { dirty, saveState } = useCampaignPersistenceStore.getState();
  const store = getCampaignStoreForRoster()?.getState();
  return (
    !dirty && saveState !== 'conflict' && store?.dayAdvanceInFlight !== true
  );
}

/** Reads the saved campaign again. An edit made meanwhile stops the read. */
export async function readSavedCampaignAgain(
  campaignId: string,
  announcedVersion?: number,
): Promise<void> {
  const current = () =>
    canReadAgain() &&
    (announcedVersion === undefined ||
      useCampaignPersistenceStore.getState().baseVersion < announcedVersion);
  if (!current()) return;
  await useCampaignPersistenceStore
    .getState()
    .refreshAfterCommittedCommand(
      { kind: 'committed', state: { campaignId } },
      { isCurrent: current },
    );
}

function hostAuthorization(coopSession: ICoopSession): string | null {
  const matchId = getCoopMatchId(coopSession);
  try {
    return matchId && heldHostSession(matchId)
      ? (coopRecordAuthHeaders({ coopSession }).Authorization ?? null)
      : null;
  } catch {
    // Storage denied to this window cannot establish a host identity.
    return null;
  }
}

/** Only an installed source row can acknowledge a version. A guest follows its mirror. */
function installedCursor(): ICampaignCursor | null {
  const { campaignId, baseVersion, metadata, legacyUnadopted, saveState } =
    useCampaignPersistenceStore.getState();
  const campaign = getCampaignStoreForRoster()?.getState().campaign;
  if (
    !campaignId ||
    campaign?.id !== campaignId ||
    !metadata.instanceId ||
    !Number.isSafeInteger(baseVersion) ||
    baseVersion < 1 ||
    metadata.version !== baseVersion ||
    metadata.authority?.role !== 'source' ||
    legacyUnadopted ||
    saveState === 'conflict' ||
    useCampaignDamageStore.getState().damaged[campaignId] ||
    campaign.coopSession?.mode === 'guest'
  )
    return null;

  const cursor = {
    campaignId,
    instanceId: metadata.instanceId,
    version: baseVersion,
  };
  if (!campaign.coopSession) return cursor;
  if (!getCoopMatchId(campaign.coopSession)) return null;
  return { ...cursor, authorization: hostAuthorization(campaign.coopSession) };
}

/**
 * A tab can learn the match id or receive the host's sign-in only after its
 * first read. Verify the offer with that sign-in. Never install this body.
 */
async function discoverHostSupport(
  cursor: ICampaignCursor,
  signal: AbortSignal,
): Promise<Response | null> {
  const campaign = getCampaignStoreForRoster()?.getState().campaign;
  if (
    !cursor.authorization ||
    campaign?.id !== cursor.campaignId ||
    campaign.coopSession?.mode !== 'host'
  )
    return null;
  const response = await fetchCampaignRecord(cursor.campaignId, signal);
  if (
    !response.ok ||
    !offersCampaignChanges(response) ||
    response.headers.get(CAMPAIGN_DAMAGED_HEADER)
  )
    return null;
  const row = (await response.json()) as SerializedCampaign;
  return matchesCampaignWriteSource(row, {
    ...cursor,
    rootForceId: campaign.rootForceId,
  }) &&
    row.version >= cursor.version &&
    row.body.coopSession?.mode === 'host' &&
    getCoopMatchId(row.body.coopSession) ===
      getCoopMatchId(campaign.coopSession)
    ? response
    : null;
}

function canRefresh(): boolean {
  const state = useCampaignPersistenceStore.getState();
  return canReadAgain() && state.saveState !== 'saving' && !state.saveRefusal;
}

function readChangedRow(
  { campaignId, instanceId, version, authorization }: ICampaignCursor,
  minimumVersion: number,
  signal: AbortSignal,
): Promise<boolean> {
  const open = whileOpen();
  const session = getCampaignStoreForRoster()?.getState().campaign?.coopSession;
  const { editSeq, refreshAfterCommittedCommand } =
    useCampaignPersistenceStore.getState();
  return refreshAfterCommittedCommand(
    { kind: 'committed', state: { campaignId } },
    {
      signal,
      expected: { instanceId, minimumVersion },
      isCurrent: () => {
        const state = useCampaignPersistenceStore.getState();
        return (
          !signal.aborted &&
          open() &&
          (!session || authorization === hostAuthorization(session)) &&
          canRefresh() &&
          state.editSeq === editSeq &&
          state.baseVersion === version &&
          state.metadata.instanceId === instanceId
        );
      },
    },
  );
}

/** One deferred hint per visit, even when several peers report the same save. */
function listenToPeers(
  peerSaved: (campaignId: string, version: number) => void,
) {
  let waiting:
    | { saved: ICampaignSaveAnnouncement; open: () => boolean }
    | undefined;
  let busy = false;
  let stopped = false;
  function drain(): void {
    if (stopped || busy || !waiting) return;
    const { saved, open } = waiting;
    const state = useCampaignPersistenceStore.getState();
    const live = getCampaignStoreForRoster()?.getState();
    const campaign = live?.campaign;
    if (
      !open() ||
      !saved.version ||
      saved.version <= state.baseVersion ||
      state.campaignId !== saved.campaignId ||
      campaign?.id !== saved.campaignId ||
      campaign.coopSession?.mode === 'guest' ||
      state.saveState === 'conflict'
    ) {
      waiting = undefined;
      return;
    }
    if (
      live?.dayAdvanceInFlight ||
      state.saveState === 'saving' ||
      (state.dirty && campaign.coopSession)
    )
      return;
    waiting = undefined;
    if (
      !state.dirty &&
      campaignChangesSupported(saved.campaignId, state.metadata.instanceId)
    ) {
      peerSaved(saved.campaignId, saved.version);
      return;
    }
    busy = true;
    const handled = state.dirty
      ? state.saveCampaign().then((result) => {
          if (
            !stopped &&
            open() &&
            (result.status === 'conflict' || result.status === 'error')
          ) {
            tellChangedElsewhere();
          }
        })
      : readSavedCampaignAgain(saved.campaignId, saved.version);
    void handled.finally(() => {
      busy = false;
      drain();
    });
  }
  const stopListening = onCampaignSavedElsewhere((saved) => {
    if (
      !Number.isSafeInteger(saved.version) ||
      saved.campaignId !== useCampaignPersistenceStore.getState().campaignId
    )
      return;
    if (
      !waiting?.open() ||
      (saved.version ?? 0) > (waiting.saved.version ?? 0)
    ) {
      waiting = { saved, open: whileOpen() };
    }
    drain();
  });
  return {
    drain,
    stop() {
      stopped = true;
      stopListening();
    },
  };
}

function tellChangedElsewhere(): void {
  toast({
    message:
      'This campaign was changed in another window. Your latest changes here cannot be saved on top of it. Open the campaign dashboard to choose.',
    variant: 'warning',
    duration: 7000,
  });
}

let uninstall: (() => void) | null = null;

/** Starts announcing and listening. A second call does nothing. */
export function installCampaignWindowSync(): void {
  if (uninstall !== null || typeof window === 'undefined') return;
  // Roster-only edits may not yet have marked the campaign dirty.
  let roster = useCampaignRosterStore.getState();
  const changes = listenForCampaignChanges({
    cursor: installedCursor,
    discover: discoverHostSupport,
    canRead: () => canRefresh() && useCampaignRosterStore.getState() === roster,
    notice: ({ campaignId, instanceId }, version) =>
      checkPendingCampaignWrite(campaignId, instanceId, version),
    read: readChangedRow,
  });
  const peers = listenToPeers(changes.peerSaved);
  const sync = () => {
    changes.sync();
    peers.drain();
  };
  const stopCampaign = getCampaignStoreForRoster()?.subscribe(
    (state, previous) => {
      if (
        state.dayAdvanceInFlight !== previous.dayAdvanceInFlight ||
        state.campaign?.id !== previous.campaign?.id ||
        state.campaign?.coopSession !== previous.campaign?.coopSession
      ) {
        void Promise.resolve().then(sync);
      }
    },
  );
  const stopDamage = useCampaignDamageStore.subscribe(changes.sync);
  const stopAnnouncing = useCampaignPersistenceStore.subscribe(
    (state, previous) => {
      if (state.metadata !== previous.metadata)
        roster = useCampaignRosterStore.getState();
      sync();
      if (
        state.campaignId !== null &&
        state.campaignId === previous.campaignId &&
        state.baseVersion > previous.baseVersion
      ) {
        announceCampaignSave({
          campaignId: state.campaignId,
          version: state.baseVersion,
        });
      }
    },
  );
  uninstall = () => {
    changes.stop();
    peers.stop();
    stopCampaign?.();
    stopDamage();
    stopAnnouncing();
  };
}

export function uninstallCampaignWindowSync(): void {
  uninstall?.();
  uninstall = null;
}
