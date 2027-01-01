/**
 * Whether the open campaign has unsaved changes that no browser storage holds,
 * so that they are gone with this page unless the server gets them first.
 */
import { createStore } from 'zustand/vanilla';

import { toastEditOnlyHere } from './campaignStorageFull';
import { getCampaignStoreForRoster } from './campaignStoreAccessor';

/** The campaign whose changes only this page has. Its storage decides it. */
export const editOnlyHere = createStore<{
  readonly campaignId: string | null;
}>(() => ({ campaignId: null }));

export const isEditOnlyHere = (campaignId: string): boolean =>
  editOnlyHere.getState().campaignId === campaignId;

type Reason = Parameters<typeof toastEditOnlyHere>[0];

let why: Reason = { full: true, otherWindow: false };
let told = false;
let withdraw: (() => void) | undefined;
/** How many running actions tell the player of a refused write themselves. */
let reporting = 0;

/** Tells the player once until the changes are stored or saved. A day that
 * does not fit tells of itself, and so does an action that is reporting. */
function tell(): void {
  if (
    told ||
    reporting > 0 ||
    editOnlyHere.getState().campaignId === null ||
    getCampaignStoreForRoster()?.getState().dayAdvanceInFlight
  )
    return;
  told = true;
  withdraw = toastEditOnlyHere(why);
}

/**
 * Called after each write of the campaign or its roster, with null when no
 * unsaved change is missing from the storage. That also withdraws the notice.
 * A change that is taken back or saved in the same step is not told.
 */
export function noteEditOnlyHere(
  campaignId: string | null,
  reason: Reason,
): void {
  why = reason;
  if (editOnlyHere.getState().campaignId !== campaignId) {
    withdraw?.();
    withdraw = undefined;
    told = false;
    editOnlyHere.setState({ campaignId });
  }
  if (campaignId !== null) void Promise.resolve().then(tell);
}

/**
 * For an action that tells the player itself what became of a change that did
 * not fit. Call the returned function once it has, with true if it said to keep
 * the page open.
 */
export function reportsRefusedWrites(): (saidToStay?: boolean) => void {
  reporting += 1;
  return (saidToStay = false) => {
    reporting -= 1;
    if (saidToStay && editOnlyHere.getState().campaignId !== null) told = true;
    tell();
  };
}
