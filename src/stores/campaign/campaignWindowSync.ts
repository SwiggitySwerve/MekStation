/**
 * Keeps the campaign open in several windows of one browser the same.
 *
 * A window that comes to hold a newer saved version announces it. A window that
 * holds an older one and no unsaved edits reads the campaign again. One with
 * unsaved edits saves them at once: the server takes a change it already holds,
 * and a change that stays unsaved is told to the player, who settles it on the
 * save card.
 */
import { toast } from '@/components/shared/Toast';

import {
  announceCampaignSave,
  onCampaignSavedElsewhere,
  type ICampaignSaveAnnouncement,
} from './campaignSaveAnnouncements';
import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';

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
): Promise<void> {
  if (!canReadAgain()) return;
  await useCampaignPersistenceStore
    .getState()
    .refreshAfterCommittedCommand(
      { kind: 'committed', state: { campaignId } },
      { isCurrent: canReadAgain },
    );
}

/** Bring this window to the saved version, or keep its change for the player. */
function catchUpWithSavedCampaign(saved: ICampaignSaveAnnouncement): void {
  const state = useCampaignPersistenceStore.getState();
  const campaign = getCampaignStoreForRoster()?.getState().campaign;
  if (
    saved.version === undefined ||
    state.campaignId !== saved.campaignId ||
    campaign?.id !== saved.campaignId ||
    saved.version <= state.baseVersion ||
    // A guest's copy follows its host, not the saved row.
    campaign.coopSession?.mode === 'guest'
  ) {
    return;
  }
  if (getCampaignStoreForRoster()?.getState().dayAdvanceInFlight) {
    // A day reads the record itself; look again once it is done.
    const stop = getCampaignStoreForRoster()?.subscribe((next) => {
      if (next.dayAdvanceInFlight) return;
      stop?.();
      catchUpWithSavedCampaign(saved);
    });
    return;
  }
  if (canReadAgain()) {
    void readSavedCampaignAgain(saved.campaignId);
    return;
  }
  if (state.saveState === 'conflict') return;
  if (campaign.coopSession) {
    // A host's change is on its way to the server, which answers it: it is
    // saved, or taken back with its own message. Look again once it is.
    const stop = useCampaignPersistenceStore.subscribe((next) => {
      if (next.dirty && next.campaignId === saved.campaignId) return;
      stop();
      catchUpWithSavedCampaign(saved);
    });
    return;
  }
  void state.saveCampaign().then((result) => {
    // Refused, or the server was not reached: the change is still only here.
    if (result.status === 'conflict' || result.status === 'error') {
      tellChangedElsewhere();
    }
  });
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
  const stopListening = onCampaignSavedElsewhere(catchUpWithSavedCampaign);
  const stopAnnouncing = useCampaignPersistenceStore.subscribe(
    (state, previous) => {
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
    stopListening();
    stopAnnouncing();
  };
}

export function uninstallCampaignWindowSync(): void {
  uninstall?.();
  uninstall = null;
}
