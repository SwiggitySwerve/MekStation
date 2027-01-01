/**
 * Campaign persistence wiring
 *
 * Bridges `useCampaignStore` mutations to `useCampaignPersistenceStore`'s
 * dirty tracking. Subscribing to the campaign store and
 * calling `markDirty` whenever the live `campaign` object reference
 * changes means day advancement and any edit re-arm the auto-save
 * debounce without each mutation site having to know about persistence.
 *
 * The campaign store treats `ICampaign` as immutable — every mutation
 * (day pipeline, `updateCampaign`, outcome application) produces a NEW
 * campaign object — so a reference-identity check is a reliable dirty
 * signal.
 *
 * The same install/uninstall pair owns the discard-time flush listeners:
 * `pagehide` and a hidden `visibilitychange` are where a
 * document goes away, and the pending envelope has to reach the server
 * before it does. `beforeunload` is deliberately NOT registered - it
 * fires nowhere `pagehide` does not, and registering it disables bfcache
 * in some engines, which works against not losing state.
 *
 * The pair also owns the `online` listener that runs a waiting retry of a
 * failed save at once, and shows every new server copy to the loan log.
 */

import type { ICampaign } from '@/types/campaign/Campaign';

import { usePilotStore } from '@/stores/usePilotStore';
import { loadPilotsAfresh } from '@/stores/usePilotStore.api';

import { forgetStoredLoans, noteStoredLoans } from './campaignLoanLog';
import {
  getCampaignStoreForRoster,
  isInstallingServerCampaign,
} from './campaignStoreAccessor';
import {
  installCampaignWindowSync,
  uninstallCampaignWindowSync,
} from './campaignWindowSync';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';

/** The currently-installed unsubscribe handle, or `null`. */
let unsubscribe: (() => void) | null = null;

/** Stops showing server copies to the loan log, while it does. */
let stopNotingLoans: (() => void) | null = null;

/** The campaign object reference last observed by the subscription. */
let lastCampaign: ICampaign | null = null;

/**
 * How many battle corrections each campaign had when this page last held it.
 * The pilots it holds may be from before any later one.
 */
const seenCorrections = new Map<string, number>();

/** True while the discard-flush listeners are registered. */
let discardListenersInstalled = false;

/** Reads the pilots afresh when the campaign has corrections new to this page. */
function noteCorrections({ id, battleCorrections }: ICampaign): void {
  const now = battleCorrections?.length ?? 0;
  const before = seenCorrections.get(id) ?? 0;
  seenCorrections.set(id, now);
  if (now > before)
    void loadPilotsAfresh(usePilotStore.setState, usePilotStore.getState);
}

/** A document being discarded: flush whatever the debounce still holds. */
function handlePageHide(): void {
  useCampaignPersistenceStore.getState().flushPendingMutations();
}

/** Hiding saves what is left; a return checks what that save still owes. */
function handleVisibilityChange(): void {
  const store = useCampaignPersistenceStore.getState();
  if (document.visibilityState === 'hidden') {
    store.flushPendingMutations();
    return;
  }
  store.reconcileAfterDiscardFlush();
}

/** A save that failed while offline need not wait out its retry timer. */
function handleOnline(): void {
  useCampaignPersistenceStore.getState().retryFailedSaveNow();
}

/** Idempotent, and a no-op wherever there is no document (SSR). */
function installDiscardFlushListeners(): void {
  if (discardListenersInstalled || typeof window === 'undefined') {
    return;
  }
  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('online', handleOnline);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  discardListenersInstalled = true;
}

function uninstallDiscardFlushListeners(): void {
  if (!discardListenersInstalled) {
    return;
  }
  window.removeEventListener('pagehide', handlePageHide);
  window.removeEventListener('online', handleOnline);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  discardListenersInstalled = false;
}

/**
 * Install the campaign-store -> persistence-store dirty bridge. Idempotent
 * — a second call is a no-op while a subscription is already installed.
 *
 * The first observed campaign (e.g. just after `loadCampaign`) is recorded
 * as the baseline WITHOUT marking dirty, so a fresh load does not
 * immediately schedule a redundant save. Every subsequent reference change
 * marks dirty.
 */
export function installCampaignPersistenceWiring(): void {
  // Before the store check: the discard flush reads the persistence store
  // directly, so it stays useful even where the campaign-store accessor
  // is not registered yet.
  installDiscardFlushListeners();
  installCampaignWindowSync();
  if (unsubscribe !== null) {
    return;
  }
  const store = getCampaignStoreForRoster();
  if (!store) {
    return;
  }
  lastCampaign = store.getState().campaign;
  if (lastCampaign) noteCorrections(lastCampaign);
  noteStoredLoans(useCampaignPersistenceStore.getState().lastPersistedCampaign);
  stopNotingLoans = useCampaignPersistenceStore.subscribe((now, before) => {
    if (now.lastPersistedCampaign !== before.lastPersistedCampaign)
      noteStoredLoans(now.lastPersistedCampaign);
  });
  unsubscribe = store.subscribe((state) => {
    const next = state.campaign;
    if (next === lastCampaign) {
      return;
    }
    const hadCampaign = lastCampaign !== null;
    if (next) noteCorrections(next);
    lastCampaign = next;
    // Installing a server copy is no edit; the baseline still advances.
    if (next && hadCampaign && !isInstallingServerCampaign(store, next)) {
      useCampaignPersistenceStore.getState().markDirty();
    }
  });
}

/**
 * Tear down the dirty bridge. Used by tests and store resets.
 */
export function uninstallCampaignPersistenceWiring(): void {
  uninstallDiscardFlushListeners();
  uninstallCampaignWindowSync();
  if (unsubscribe !== null) {
    unsubscribe();
    unsubscribe = null;
  }
  stopNotingLoans?.();
  stopNotingLoans = null;
  lastCampaign = null;
  seenCorrections.clear();
  forgetStoredLoans();
}
