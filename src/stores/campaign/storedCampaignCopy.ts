/** The campaign and roster a browser copy may offer to another window. */
import type { StateStorage, StorageValue } from 'zustand/middleware';

import type { ICampaignHostBase } from '@/lib/campaign/coop/campaignHostFoldStore';
import type { IPendingWrite } from '@/lib/campaign/persistence/campaignPendingWrite';
import type { ICoopSession } from '@/types/campaign/CoopSession';

import { campaignHostBase } from '@/lib/campaign/coop/campaignHostFoldStore';
import {
  evaluateCampaignCache,
  type ICampaignCacheKey,
} from '@/lib/campaign/persistence/campaignCacheKey';
import { CAMPAIGN_ROSTER_STORE_NAME } from '@/services/persistence/browserStoreNames';
import {
  clientSafeStorage,
  writeIfRoom,
} from '@/stores/utils/clientSafeStorage';

import type { IPersistedActivity } from './campaignActivityEntries';

import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { confirmingTrade } from './campaignTradeConfirmation';
import { isPromiseLike } from './maybePromise';
import { rosterCopyLag, type RosterCopyLag } from './storedRosterCopy';

/** The parts of the persisted campaign state this module reads. */
export interface IPersistedCampaign extends IPersistedActivity {
  readonly campaign?: {
    readonly id: string;
    readonly name?: string;
    readonly rootForceId: string;
    readonly coopSession?: { readonly mode: string; readonly matchId?: string };
    readonly pendingBattleOutcomes?: readonly { readonly matchId: string }[];
    readonly processedBattleIds?: readonly string[];
  } | null;
  /** The server's record this copy started from; none when it has none. */
  readonly cachedCampaignKey?: ICampaignCacheKey | null;
  readonly pendingWrite?: IPendingWrite | null;
  /** The campaign, if this is a host's copy with edits the server lacks. */
  readonly hostEdits?: string | null;
  /** The base of an unconfirmed trade. It cannot serve as a cache hit. */
  readonly pendingTradeBase?: ICampaignCacheKey | null;
  /**
   * An unsaved host edit carries a trade whose old writes can still land. With
   * `pendingTradeBase`, that is an earlier trade under the unconfirmed one.
   */
  readonly keptHostTrade?: true;
  /** Only in a host's copy: what it was built on. See campaignHostFoldStore. */
  readonly hostBase?: ICampaignHostBase;
  /** See storedRosterCopy; absent when the stored roster is up to date. */
  readonly rosterLag?: RosterCopyLag;
}

/** The campaign a stored roster text belongs to. */
export const rosterOwner = (text: string): string | null | undefined =>
  (JSON.parse(text) as { state?: { campaignId?: string | null } }).state
    ?.campaignId;

/** True for recoverable edits and local campaigns, null for a provisional trade. */
export function isUnsaved({
  campaign,
  cachedCampaignKey,
  pendingWrite,
  hostEdits,
  pendingTradeBase,
  keptHostTrade,
}: IPersistedCampaign): boolean | null {
  if (pendingTradeBase !== undefined) return null;
  if (!campaign) return false;
  if (
    (keptHostTrade === true || hostEdits === campaign.id) &&
    campaign.coopSession?.mode === 'host'
  )
    return true;
  // A guest's copy is only a view of what the host has.
  const onlyHere = !cachedCampaignKey && campaign.coopSession?.mode !== 'guest';
  return onlyHere || pendingWrite?.campaignId === campaign.id;
}

/**
 * The one transition of `hostEdits`, taken with every change of the save state:
 * - a page that has not read the open campaign leaves the mark as it found it;
 * - an edit of a host marks the copy, and so does a read that finds one;
 * - a confirmed save, a rollback, a server row put over the copy, and the end
 *   of the session clear it: nothing is owed, or `pendingWrite` says so.
 * A failed read or save whose edit stands changes nothing. The mark lets no
 * page save the copy: the row, the session and the host decide that.
 */
export function hostEditsAfter(
  save: { readonly dirty: boolean; readonly campaignId: string | null },
  open: IPersistedCampaign['campaign'],
  mark: string | null,
): string | null {
  if (!open) return mark;
  const editedUnread = save.campaignId === null && save.dirty;
  if (save.campaignId !== open.id && !editedUnread) return mark;
  return save.dirty && open.coopSession?.mode === 'host' ? open.id : null;
}

/** A trade mutates the stores before it can start its confirming save. */
let staging: { readonly campaignId: string } | null = null;

/** The edit counter in the last copy the trade itself wrote. */
let tradeEditSeq: number | undefined;

/** Whether a trade is changing the stores of this campaign right now. */
export const stagingTrade = (campaignId: string): boolean =>
  staging?.campaignId === campaignId;

/** Mark every cache write made by the trade, including one before an async wait. */
export function stageTradeCopy<T>(campaignId: string, change: () => T): T;
export function stageTradeCopy<T>(
  campaignId: string,
  change: () => T | Promise<T>,
): T | Promise<T> {
  const trade = { campaignId };
  staging = trade;
  const finish = (): void => {
    if (staging === trade) staging = null;
  };
  try {
    const result = change();
    if (isPromiseLike(result)) return result.finally(finish);
    finish();
    return result;
  } catch (error) {
    finish();
    throw error;
  }
}

/** Keep even later edits private until settlement. An acknowledgement changes the key. */
function provisionalTrade(
  state: IPersistedCampaign,
  previous?: IPersistedCampaign,
): boolean {
  if (!state.campaign) return false;
  if (staging?.campaignId === state.campaign.id) return true;
  if (
    previous?.pendingTradeBase === undefined ||
    previous.campaign?.id !== state.campaign.id ||
    previous.pendingTradeBase !== state.cachedCampaignKey
  )
    return false;
  return !!confirmingTrade()?.isOpen();
}

/** The last copy with a base: the same parts give the same object again. */
let based: {
  readonly state: IPersistedCampaign;
  readonly copy: IPersistedCampaign;
} | null = null;

/** Adds what a host's copy was built on. */
function withHostBase<S extends IPersistedCampaign>(state: S): S {
  const { campaign } = state;
  const hostBase =
    campaign?.coopSession?.mode === 'host'
      ? campaignHostBase(campaign.id, campaign.coopSession as ICoopSession)
      : undefined;
  if (!hostBase) return state;
  if (based?.state !== state || based.copy.hostBase !== hostBase)
    based = { state, copy: { ...state, hostBase } };
  return based.copy as S;
}

/** The same host goes on in the same room from the very row it had before. */
export function keepsHostBase(
  { campaign: host, cachedCampaignKey: key }: IPersistedCampaign,
  previous?: IPersistedCampaign,
): boolean {
  const before = previous?.campaign;
  const base = previous?.pendingTradeBase ?? previous?.cachedCampaignKey;
  return (
    host?.coopSession?.mode === 'host' &&
    before?.id === host.id &&
    before.rootForceId === host.rootForceId &&
    before.coopSession?.mode === 'host' &&
    before.coopSession.matchId === host.coopSession.matchId &&
    !!key &&
    !!base &&
    evaluateCampaignCache(base, key).kind === 'usable'
  );
}

/** Replace the cache key during a trade so the quota check still tests the whole write. */
export function storedCopy<S extends IPersistedCampaign>(
  state: S,
  previous?: IPersistedCampaign,
): S {
  // A lag is not a store field. Write it, and the first copy without it.
  const rosterLag = rosterCopyLag();
  const copy = withHostBase(state);
  const cached = rosterLag ? { ...copy, rosterLag } : copy;
  if (staging && staging.campaignId === state.campaign?.id)
    tradeEditSeq = state.pendingWrite?.editSeq;
  if (provisionalTrade(state, previous))
    return {
      ...cached,
      cachedCampaignKey: undefined,
      pendingTradeBase: state.cachedCampaignKey ?? null,
      ...(previous?.keptHostTrade === true &&
        previous.campaign?.id === state.campaign?.id && {
          keptHostTrade: true as const,
        }),
    };
  // An edit after the confirmation ended makes the provisional copy visible.
  // Keep the warning only while the same host still has that exact base.
  if (
    (previous?.keptHostTrade === true ||
      previous?.pendingTradeBase !== undefined) &&
    keepsHostBase(state, previous)
  )
    return { ...cached, keptHostTrade: true };
  return cached;
}

/** Publish what was kept without granting it a new server version. */
export function retainedTradeCopy(
  state: IPersistedCampaign,
): IPersistedCampaign {
  const { pendingTradeBase, ...copy } = state;
  return {
    ...copy,
    cachedCampaignKey: pendingTradeBase,
    ...(copy.campaign?.coopSession?.mode === 'host' && { keptHostTrade: true }),
  };
}

/**
 * What to put aside of a campaign that is left while its trade waits. An edit
 * made after the trade keeps the whole copy, as an unsaved one. A trade alone
 * stays provisional, so that the server's record decides it.
 */
export function leftCopy(state: IPersistedCampaign): IPersistedCampaign {
  if (
    state.pendingTradeBase === undefined ||
    !state.pendingWrite ||
    state.pendingWrite.editSeq === tradeEditSeq
  )
    return state;
  return retainedTradeCopy(state);
}

/** Only the server can answer for a provisional trade. Retain the shared log. */
export function readableCopy<S extends IPersistedCampaign>(
  stored: StorageValue<S> | null,
): StorageValue<S> | null {
  if (!stored || stored.state.pendingTradeBase === undefined) return stored;
  return {
    ...stored,
    state: {
      ...stored.state,
      campaign: null,
      cachedCampaignKey: null,
      pendingWrite: null,
      rosterLag: 'server',
    },
  };
}

/** Publish the retained edit and its paired payment without claiming a save. */
export function keepLaterTradeEdit(
  campaignId: string,
  roster: string | null,
  rosterWindowStorage: StateStorage,
): void {
  const store = getCampaignStoreForRoster();
  if (store?.getState().campaign?.id !== campaignId) return;
  if (
    roster &&
    rosterOwner(roster) === campaignId &&
    clientSafeStorage.getItem(CAMPAIGN_ROSTER_STORE_NAME) !== roster
  )
    writeIfRoom(() =>
      rosterWindowStorage.setItem(CAMPAIGN_ROSTER_STORE_NAME, roster),
    );
  // Run the persist adapter without publishing a second mutation to subscribers.
  writeIfRoom(() => store.setState((current) => current));
}
