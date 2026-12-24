/**
 * Keeps the campaign open in several windows of one browser the same.
 *
 * A window that comes to hold a newer saved version announces it. A window that
 * holds an older one and no unsaved edits reads the campaign again. One with
 * unsaved edits keeps them and says so: its next save is refused, and the
 * player chooses on the save card.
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

function handleSavedElsewhere(saved: ICampaignSaveAnnouncement): void {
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
      handleSavedElsewhere(saved);
    });
    return;
  }
  if (canReadAgain()) {
    // An edit made while the row is being read stops the read.
    void state.refreshAfterCommittedCommand(
      { kind: 'committed', state: { campaignId: saved.campaignId } },
      { isCurrent: canReadAgain },
    );
    return;
  }
  if (state.saveState === 'conflict') return;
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
  const stopListening = onCampaignSavedElsewhere(handleSavedElsewhere);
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
