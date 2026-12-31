import type { CampaignSaveSnapshot } from '@/stores/campaign/campaignSaveState';

import { isPendingWriteConflict } from '@/stores/campaign/campaignSaveState';

const UNSENT_DETAIL = 'Changes stay local and unsent.';

export const CAMPAIGN_SAVE_CARD_ID = 'campaign-save-status';

/** Name of the way back to the save bar, wherever it is shown. */
export function saveDetailsLabel(label: string, detail?: string): string {
  return `Campaign save: ${label}.${detail ? ' ' + detail : ''} View save details.`;
}

/** Where the player settles what a campaign's save could not. */
export const campaignSaveHref = (campaignId: string): string =>
  `/gameplay/campaigns/${campaignId}#${CAMPAIGN_SAVE_CARD_ID}`;

/**
 * The ONE badge for the copy's state. Unsaved edits outrank `saved`, so a copy
 * that still owes the server work can never read Saved (the reducer holds the
 * same line: `saved` implies `!dirty`). A failed or refused save is shown as
 * failed even while edits are pending, so it is visibly not saved.
 */
export function describeSaveState(
  state: Pick<
    CampaignSaveSnapshot,
    'saveState' | 'dirty' | 'recoveredPendingWrite' | 'saveConflict'
  >,
  readOnly = false,
): {
  label: string;
  variant: 'success' | 'info' | 'warning' | 'red' | 'muted';
  showInNavigation: boolean;
  unsentDetail?: string;
} {
  if (
    readOnly &&
    (isPendingWriteConflict(state) ||
      (state.saveState === 'idle' &&
        state.dirty &&
        state.recoveredPendingWrite))
  ) {
    return {
      label: state.saveState === 'conflict' ? 'Conflict' : 'Local Edits Unsent',
      variant: 'warning',
      showInNavigation: true,
      unsentDetail: UNSENT_DETAIL,
    };
  }
  if (state.saveState === 'conflict')
    return {
      label: 'Conflict',
      variant: 'red',
      showInNavigation: true,
      unsentDetail: isPendingWriteConflict(state)
        ? `${UNSENT_DETAIL} Saving is paused until you choose Use Server Version.`
        : undefined,
    };
  if (state.saveState === 'saving')
    return { label: 'Saving…', variant: 'info', showInNavigation: true };
  if (state.saveState === 'error') {
    return { label: 'Save Failed', variant: 'warning', showInNavigation: true };
  }
  if (state.dirty) {
    return {
      label: state.recoveredPendingWrite
        ? 'Recovered Unsaved Changes'
        : 'Unsaved Changes',
      variant: 'warning',
      showInNavigation: true,
    };
  }
  if (state.saveState === 'saved')
    return { label: 'Saved', variant: 'success', showInNavigation: false };
  return { label: 'Idle', variant: 'muted', showInNavigation: false };
}
