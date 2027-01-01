/**
 * Two windows, one browser storage.
 *
 * Every window of a browser writes the campaign it has open whole under one
 * key (`campaign-store`), and its roster under another. A window that writes
 * after another one had unsaved edits there would erase them. So each write
 * names its writer, and a window about to replace a copy it did not write or
 * read, and that holds what the server does not, first puts that copy aside
 * under its campaign's own key. Opening that campaign brings it back, and the
 * unsaved-edit marker in it then decides as after any reload.
 *
 * The same holds inside one window that opens another campaign while edits of
 * the last one are unsaved, or while the server does not have it at all. It
 * remembers what it had, because another window can have written since.
 *
 * A trade made on a copy that already keeps an undecided one, or any unsaved
 * solo edit, puts that copy aside too: the trade's own copy is hidden from the
 * next page. The copy goes once the open campaign is stored again, as saved or
 * as kept.
 */
import type {
  PersistStorage,
  StateStorage,
  StorageValue,
} from 'zustand/middleware';

import type { ICampaignCacheKey } from '@/lib/campaign/persistence/campaignCacheKey';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  type IPendingWrite,
  landedWrite,
  parsePendingWrite,
} from '@/lib/campaign/persistence/campaignPendingWrite';
import { CAMPAIGN_STORE_PERSIST_NAME } from '@/lib/campaign/persistence/lifecycleStorage';
import { CAMPAIGN_ROSTER_STORE_NAME } from '@/services/persistence/browserStoreNames';
import { changedStateStorage } from '@/stores/utils/changedStateStorage';
import {
  clientSafeStorage,
  isStorageFull,
  writeIfRoom,
} from '@/stores/utils/clientSafeStorage';
import { lifecycleAwareStorage } from '@/stores/utils/lifecycleAwareStorage';
import { logger } from '@/utils/logger';

import {
  createActivityWriter,
  restoreActivity,
  type IPersistedActivity,
} from './campaignActivityEntries';
import { noteEditOnlyHere } from './campaignOnlyHere';
import { toastDayEditsLost, unsavedCopyStays } from './campaignStorageFull';
import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { editsSinceDay } from './dayEdits';
import {
  type IPersistedCampaign,
  isUnsaved,
  keepLaterTradeEdit,
  keepsHostBase,
  leftCopy,
  readableCopy,
  retainedTradeCopy,
  rosterOwner,
  stagingTrade,
  storedCopy,
} from './storedCampaignCopy';
import {
  isRosterMissing,
  noteReadRosterLag,
  noteRosterSaved,
  noteRosterWrite,
} from './storedRosterCopy';

const WRITER_KEY = 'open-campaign-writer';
const UNSAVED_COPY_PREFIX = 'unsaved-campaign-';

/** Who wrote the two shared keys last. */
interface IWriter {
  readonly window: string;
  /** New with every campaign write, so a reader can tell its copy is current. */
  readonly stamp: string;
  readonly campaignId: string | null;
  /** True for edits or a local campaign. Null while a trade awaits its answer. */
  readonly unsaved: boolean | null;
  /** The window that wrote the roster key last. */
  readonly rosterWindow: string;
  /** The last save of a host that the stored copy goes on from. */
  readonly sentSave?: ISentHostSave;
}

/** A save of a host that a copy goes on from. See `followsSave`. */
export interface ISentHostSave {
  readonly name: string;
  /** What the server can recognize it by. None before it is sent. */
  readonly proof?: IHostSaveProof;
}

export interface IHostSaveProof {
  /** The write ID and the digest of its request, for a receipt. */
  readonly id: string;
  readonly digest: string;
  /** The digest of the record it makes (`sentEnvelopeDigest`). */
  readonly envelope: string;
  readonly baseVersion: number;
  /** Its room: the server gives a receipt only to that host. */
  readonly matchId?: string;
}

interface IUnsavedCopy {
  readonly window: string;
  readonly campaign: string;
  readonly roster: string | null;
  /** A solo copy with a trade on top. Its marker also names that one's saves. */
  readonly underTrade?: true;
  /** The write it is a copy of, if it was the latest one. */
  readonly stamp?: string;
  /** The last save of a host that this copy goes on from. See `followsSave`. */
  readonly sentSave?: ISentHostSave;
}

/** What the key of a campaign holds: the newest copy, with the others in it. */
interface IUnsavedCopies extends IUnsavedCopy {
  readonly older?: readonly IUnsavedCopy[];
}

const newId = (): string => Math.random().toString(36).slice(2);

/** This document. A reload is a new one, which takes over the copy it reads. */
const thisWindow = newId();

function parseCopy<T>(raw: string | null): T | null {
  try {
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

function read<T>(
  key: string,
  storage: StateStorage = clientSafeStorage,
): T | null {
  try {
    return parseCopy<T>(storage.getItem(key) as string | null);
  } catch {
    // The browser can refuse even a read of local storage.
    return null;
  }
}

function write(key: string, value: object): void {
  clientSafeStorage.setItem(key, JSON.stringify(value));
}

/** The writer of the copy this document started from. */
const inherited = read<IWriter>(WRITER_KEY);

/** Whether this document wrote the stored copy, or started from exactly it. */
function isOwn(writer: IWriter): boolean {
  return writer.window === thisWindow || writer.stamp === inherited?.stamp;
}

/**
 * The write this document started from, while it holds the edits of it. A copy
 * put aside of that very write has nothing that this page has not.
 */
let startedFrom = inherited?.stamp;

/** The campaign state this document read or wrote last, and who wrote it. */
let held: {
  readonly value: StorageValue<IPersistedCampaign>;
  /** The last save of a host that took this copy, with any edits since. */
  readonly sentSave?: ISentHostSave;
  readonly window: string;
  readonly reopenedTrade?: boolean;
  /** The day in this copy, while it is not saved. */
  readonly day?: IDayOverCopy;
} | null = null;

/** Only a new document or a restored copy lacks the original write IDs. */
export function reopenedHostTrade(campaignId: string): boolean {
  return (
    held?.reopenedTrade === true && held.value.state.campaign?.id === campaignId
  );
}

/** An installed replacement no longer carries the old host's unsaved edit. */
export function forgetHostTrade(campaignId: string): void {
  if (
    held?.value.state.campaign?.id !== campaignId ||
    !held.value.state.keptHostTrade
  )
    return;
  const { keptHostTrade: _, ...state } = held.value.state;
  held = { window: held.window, value: { ...held.value, state } };
}

/**
 * A refusal either rolls back or leaves a genuine later edit on this page. A
 * page that closes before the answer leaves such an edit for the next one.
 * End the provisional copy before either write. Another window may have
 * replaced both keys while waiting, even if only the roster changed here.
 * A trade kept before this one is not part of the refusal and stays kept.
 */
export function finishTradeCopy(
  campaignId: string,
  rollback?: () => void,
): void {
  if (
    held?.value.state.pendingTradeBase === undefined ||
    held.value.state.campaign?.id !== campaignId
  ) {
    rollback?.();
    return;
  }
  if (rollback && !held.value.state.keptHostTrade) {
    const alone = isTradeAlone(campaignId);
    held = null;
    if (!alone) return rollback();
    // The roster and the campaign are put back in several writes.
    tradeAlone = { campaignId };
    try {
      return rollback();
    } finally {
      noteTradeAlone(campaignId);
    }
  }
  // A later edit cannot recover the write IDs lost when this page reopened.
  held = {
    ...held,
    value: { ...held.value, state: retainedTradeCopy(held.value.state) },
  };
  if (rollback) return rollback();
  keepLaterTradeEdit(campaignId, heldRoster, rosterWindowStorage);
}

/**
 * A solo trade on a saved copy was refused or stays undecided. Until the edit
 * counter moves on, this page then has nothing unsaved of the player's own.
 * Without a counter the refused trade is being taken back right now.
 */
let tradeAlone: {
  readonly campaignId: string;
  readonly editSeq?: number;
} | null = null;

/** Whether the solo trade this page holds was made on a saved copy. */
const isTradeAlone = (campaignId: string): boolean =>
  held?.value.state.campaign?.id === campaignId &&
  !held.value.state.campaign.coopSession &&
  !ownCopyUnderTrade(campaignId);

/** Notes the edit counter a trade ended with, if it was made on a saved copy. */
export function noteTradeAlone(campaignId: string): void {
  const editSeq = held?.value.state.pendingWrite?.editSeq;
  tradeAlone =
    editSeq !== undefined && isTradeAlone(campaignId)
      ? { campaignId, editSeq }
      : null;
}

/** The roster text this document read or wrote last. */
let heldRoster: string | null = null;

const unsavedKey = (campaignId: string): string =>
  `${UNSAVED_COPY_PREFIX}${campaignId}`;

/** The copies put aside for a campaign, one of each window, the newest first. */
function copiesOf(campaignId: string): readonly IUnsavedCopy[] {
  const stored = read<IUnsavedCopies>(unsavedKey(campaignId));
  if (!stored) return [];
  const { older = [], ...newest } = stored;
  return [newest, ...older];
}

function storeCopies(
  campaignId: string,
  [newest, ...older]: readonly IUnsavedCopy[],
): void {
  if (!newest) forgetUnsavedCopy(campaignId);
  else
    write(unsavedKey(campaignId), {
      ...newest,
      ...(older.length > 0 && { older }),
    } satisfies IUnsavedCopies);
}

/** Throws when they do not all fit, and has changed nothing then. A `required`
 * one is asked for before a switch, which it refuses in words for the player. */
function putAside(
  campaignId: string,
  copies: readonly IUnsavedCopy[],
  required: boolean,
): void {
  try {
    storeCopies(campaignId, copies);
  } catch (error) {
    if (!required || !isStorageFull(error)) throw error;
    const name = parseCopy<StorageValue<IPersistedCampaign>>(copies[0].campaign)
      ?.state.campaign?.name;
    throw new Error(unsavedCopyStays(name), { cause: error });
  }
}

/** Replaces each copy put aside by what `change` makes of it, null for none. */
function changeCopies(
  campaignId: string,
  change: (copy: IUnsavedCopy) => IUnsavedCopy | null,
): void {
  const copies = copiesOf(campaignId);
  const changed = copies.map(change);
  if (changed.every((copy, index) => copy === copies[index])) return;
  try {
    storeCopies(
      campaignId,
      changed.filter((copy) => copy !== null),
    );
  } catch (error) {
    logger.warn('The unsaved campaign copies could not be changed', error);
  }
}

/**
 * A window can change A's name after another window opened B. Then A's
 * campaign is the latest write, but its roster is still beside the copy
 * put aside when B was opened. Never take B's roster along with A.
 */
function storedRoster(
  writer: IWriter | null,
  name = CAMPAIGN_ROSTER_STORE_NAME,
): string | null {
  const roster = clientSafeStorage.getItem(name);
  if (!writer?.campaignId || writer.rosterWindow === writer.window)
    return roster;
  const belongs = (text?: string | null): text is string => {
    try {
      return !!text && rosterOwner(text) === writer.campaignId;
    } catch {
      // An unreadable shared roster must not hide a usable one put aside.
      return false;
    }
  };
  // The shared roster can be another window's of the same campaign. The writer's
  // own is beside its copy, also after a trade that was then not made.
  const copies = copiesOf(writer.campaignId);
  const own = copies.find((copy) => copy.window === writer.window);
  return [own?.roster, roster, copies[0]?.roster].find(belongs) ?? null;
}

function isSoloCopy(
  state: IPersistedCampaign | undefined,
  campaignId: string,
): boolean {
  return (
    state?.campaign?.id === campaignId &&
    !state.campaign.coopSession &&
    state.pendingWrite?.campaignId === campaignId
  );
}

/** Refuse before changing the roster, and check again at the storage write.
 * A trade on this window's own unsaved edits needs the spare copy for them. One
 * on a saved copy does not: it puts the other window's edits there. Only a
 * change that `canWait`, a delivery, then still leaves both copies alone. */
export function blockedTradeCopy(
  campaignId: string,
  canWait = false,
  writer = read<IWriter>(WRITER_KEY),
): string | undefined {
  const state = held?.value.state;
  const open = state?.campaign;
  if (open?.id !== campaignId || open.coopSession) return;
  if (!canWait && !isSoloCopy(state, campaignId)) return;
  if (
    copiesOf(campaignId).some((copy) => copy.window !== thisWindow) ||
    foreignEdits(writer, campaignId)
  )
    return 'Another window has unsaved changes to this campaign.';
}

/**
 * Puts the copy with a kept trade, or with unsaved solo edits, aside before the
 * first write of another trade on it, with the roster it was written with.
 * Throws when it does not fit, which refuses the new trade: what was kept
 * before it has no other copy.
 */
function keepEarlierTrade(
  campaignId: string | null,
  writer: IWriter | null,
): void {
  if (!held || !campaignId || !stagingTrade(campaignId)) return;
  const { state } = held.value;
  const solo = isSoloCopy(state, campaignId);
  if (
    state.campaign?.id !== campaignId ||
    (!state.keptHostTrade && !solo) ||
    state.pendingTradeBase !== undefined
  )
    return;
  // Only an edit from before the trade needs the spare copy. After the trade's
  // first write the marker is its own, and the returns above have been taken.
  const blocked = blockedTradeCopy(campaignId, false, writer);
  if (blocked) throw new Error(blocked);
  const own = writer?.campaignId === campaignId && isOwn(writer);
  // As when a campaign is left: a later writer's copy wins over this memory.
  if (own || clientSafeStorage.getItem(unsavedKey(campaignId)) === null)
    storeCopies(campaignId, [
      {
        window: thisWindow,
        campaign: JSON.stringify(held.value),
        roster: heldRoster,
        ...(solo && { underTrade: true as const }),
      },
      ...copiesOf(campaignId).filter((copy) => !isOwnCopy(copy)),
    ]);
  // The trade writes the roster more than once. Only the first is the old one.
  const pendingTradeBase = state.cachedCampaignKey ?? null;
  held = {
    ...held,
    value: { ...held.value, state: { ...state, pendingTradeBase } },
  };
}

/** The copy this page put aside for the solo trade it is making. */
const isUnderOwnTrade = (copy: IUnsavedCopy): boolean =>
  copy.underTrade === true && copy.window === thisWindow;

const ownCopyUnderTrade = (campaignId: string): IUnsavedCopy | undefined =>
  copiesOf(campaignId).find(isUnderOwnTrade);

/**
 * Notes a save of a solo trade in the copy under it, before the save leaves. It
 * can land after this page closed, and is not another writer's then. The copy
 * keeps its own edit counter: a save with a later one holds all of it.
 */
function noteSaveOverCopy({
  campaign,
  pendingWrite,
}: IPersistedCampaign): void {
  const copy = campaign && pendingWrite && ownCopyUnderTrade(campaign.id);
  if (!copy) return;
  const under = parseCopy<StorageValue<IPersistedCampaign>>(copy.campaign);
  if (!under?.state) return;
  const own = parsePendingWrite(under.state.pendingWrite);
  if (own?.campaignId !== campaign.id) return;
  const state = {
    ...under.state,
    pendingWrite: { ...pendingWrite, editSeq: own.editSeq },
  };
  const noted = { ...copy, campaign: JSON.stringify({ ...under, state }) };
  changeCopies(campaign.id, (other) =>
    isUnderOwnTrade(other) ? noted : other,
  );
}

/**
 * Deletes the copy under a solo trade when the server's record is a save of
 * that trade: then the record holds all of the copy, and the trade.
 */
export function dropCopyUnderStoredTrade(
  { campaignId, instanceId, version }: SerializedCampaign,
  digestOf: () => string,
): void {
  changeCopies(campaignId, (copy) => {
    if (!copy.underTrade) return copy;
    const { cachedCampaignKey: key, pendingWrite } =
      parseCopy<StorageValue<IPersistedCampaign>>(copy.campaign)?.state ?? {};
    const marker = parsePendingWrite(pendingWrite);
    if (
      !instanceId ||
      key?.instanceId !== instanceId ||
      marker?.campaignId !== campaignId ||
      marker.baseVersion !== key.revision
    )
      return copy;
    const landed = landedWrite(marker, version, digestOf);
    return landed && landed.editSeq > marker.editSeq ? null : copy;
  });
}

function foreignEdits(writer: IWriter | null, campaignId: string): boolean {
  return (
    writer?.unsaved === true &&
    writer.campaignId === campaignId &&
    !isOwn(writer)
  );
}

/** Another window's unsaved edits, of any campaign, are in the shared copy. */
const hasOtherEdits = (
  writer: IWriter | null,
): writer is IWriter & { readonly campaignId: string } =>
  writer?.unsaved === true && writer.campaignId !== null && !isOwn(writer);

/**
 * Puts the other window's edits from the shared copy aside, before the copies
 * already there. `next` is what this page is about to write in their place:
 * - `other`, another campaign: every copy stays;
 * - `edits` of its own to the same campaign: they replace its own older copy;
 * - `trade`, no more than one: false if any other window has a copy, or this
 *   page needs its own;
 * - `nothing` of its own: the same, but its own copy is obsolete.
 * Throws when there is no room. The storage is then as it was.
 */
function keepOtherEdits(
  writer: IWriter & { readonly campaignId: string },
  next: 'other' | ReturnType<typeof unsavedPart>,
  required = false,
): boolean {
  const replacesOwn = next === 'edits' || next === 'nothing';
  const stay = copiesOf(writer.campaignId).filter(
    (copy) =>
      copy.window !== writer.window && !(replacesOwn && isHeldHere(copy)),
  );
  if (stay.length > 0 && (next === 'trade' || next === 'nothing')) return false;
  const campaign = lifecycleAwareStorage.getItem(CAMPAIGN_STORE_PERSIST_NAME) as
    | string
    | null;
  if (campaign === null) return true;
  const roster = storedRoster(writer);
  const { window, stamp } = writer;
  putAside(
    writer.campaignId,
    [{ window, stamp, campaign, roster }, ...stay],
    required,
  );
  write(WRITER_KEY, { ...writer, unsaved: false });
  return true;
}

/**
 * Makes room for a trade before it changes or sends anything: its writes take
 * the shared copy. Returns why the trade must wait when another window's edits
 * there cannot be put aside. They are then still where they were.
 */
export function otherEditsAtRisk(): string | undefined {
  const writer = read<IWriter>(WRITER_KEY);
  if (!hasOtherEdits(writer)) return;
  const { campaignId } = writer;
  // The other window put this page's own edits aside. They are still open here
  // and can change places with the other ones.
  const own =
    held?.value.state.campaign?.id === campaignId &&
    !held.value.state.keptHostTrade &&
    copiesOf(campaignId).some((copy) => copy.window === thisWindow);
  try {
    // Its own go to the shared copy, so the spare one of them is not needed.
    if (keepOtherEdits(writer, own ? 'nothing' : 'trade')) {
      if (own) keepLaterTradeEdit(campaignId, heldRoster, rosterWindowStorage);
      return;
    }
  } catch {
    // The copy does not fit, or not the note that it was put aside.
  }
  return 'Another window has unsaved changes that cannot be kept during this trade. Save them there first. If that window is closed, open its campaign again to get them back.';
}

/**
 * What a write of this campaign has that the server does not: unsaved edits, no
 * more than an undecided or refused trade, or nothing.
 */
function unsavedPart(
  campaignId: string,
  state = held?.value.state,
): 'edits' | 'trade' | 'nothing' {
  if (
    tradeAlone?.campaignId === campaignId &&
    (tradeAlone.editSeq === undefined ||
      tradeAlone.editSeq === state?.pendingWrite?.editSeq)
  )
    return 'trade';
  if (state?.campaign?.id !== campaignId) return 'edits';
  const unsaved = isUnsaved(state);
  if (unsaved === null) return 'trade';
  // The server's answer moves the key first. The marker follows at once, and
  // says then whether an edit was made since.
  const { cachedCampaignKey: key, pendingWrite } = state;
  const answered =
    key && pendingWrite && pendingWrite.baseVersion < key.revision;
  return unsaved && !answered ? 'edits' : 'nothing';
}

/** A day that was put on the open campaign and is not saved yet. */
interface IDayOnPage {
  /** The campaign was not left since. */
  readonly isOpen: () => boolean;
  /** The page still has the copy the day was put on. */
  readonly isOnPage: () => boolean;
  /** The player changed the campaign after the day was put on it. */
  readonly isEdited: () => boolean;
  /** The campaign without the day, and with it, as they are stored. */
  readonly campaigns: () => readonly [before: object, day: object];
}

/** A day with the copy from before it. */
type IDayOverCopy = IDayOnPage & {
  readonly value: StorageValue<IPersistedCampaign>;
  readonly roster: string | null;
  /** Edits that hold some of the day did not go into the copy put aside. */
  areEditsLost?: boolean;
};
let dayUnderWay: IDayOverCopy | null = null;

/** Called before a day is put on the page. The returned function ends it: the
 * day was saved or taken back, or waits as an edit of the player. Ending it
 * again changes nothing. */
export function noteDayOnPage(day: IDayOnPage): () => void {
  if (!held) return () => {};
  const { value } = held;
  const noted: IDayOverCopy = { ...day, value, roster: heldRoster };
  dayUnderWay = noted;
  return () => {
    if (dayUnderWay === noted) dayUnderWay = null;
    if (held?.day === noted) held = { ...held, day: undefined };
    // The page left it. While it stays, the day tells of its edits itself.
    else if (noted.areEditsLost) toastDayEditsLost(value.state.campaign?.name);
    noted.areEditsLost = false;
  };
}

/** Whether the open campaign has a day that is not saved yet. A day of a
 * campaign, or of a copy, that is no longer open is none of it. */
export const isDayOnPage = (): boolean => held?.day !== undefined;

/** Whether the roster on the page can still be that of a day. A save without
 * an answer puts the campaign back at once, and the roster of its day last. */
export const isDayRosterOnPage = (): boolean => dayUnderWay?.isOpen() === true;

/**
 * What to put aside of a copy with a day on it. A day that is not saved is
 * taken back with its pilots' awards, also after its campaign was left, so that
 * is the copy from before the day, with what came since: battle results, and
 * the edits that hold nothing of the day.
 */
function copyWithoutDay(
  { state: now }: StorageValue<IPersistedCampaign>,
  day: IDayOverCopy,
): {
  readonly value: StorageValue<IPersistedCampaign>;
  readonly roster: string | null;
  readonly hasLater: boolean;
  readonly areEditsLost: boolean;
} {
  const { value, roster } = day;
  const { campaign: before } = value.state;
  const live = now.campaign;
  if (!before || !live)
    return { value, roster, hasLater: false, areEditsLost: false };
  const { edited, areLost } = day.isEdited()
    ? editsSinceDay(...day.campaigns(), live)
    : { edited: [], areLost: false };
  const queued = before.pendingBattleOutcomes ?? [];
  const known = new Set([
    ...queued.map(({ matchId }) => matchId),
    ...(live.processedBattleIds ?? []),
  ]);
  const results = (live.pendingBattleOutcomes ?? []).filter(
    ({ matchId }) => !known.has(matchId),
  );
  const kept = areLost ? [] : edited;
  const hasLater = results.length > 0 || edited.length > 0;
  if (results.length === 0 && kept.length === 0)
    return { value, roster, hasLater, areEditsLost: areLost };
  const campaign = {
    ...before,
    ...Object.fromEntries(
      kept.map((part) => [part, live[part as keyof typeof live]]),
    ),
    pendingBattleOutcomes: [...queued, ...results],
  };
  const state = { ...value.state, campaign, hostEdits: campaign.id };
  return {
    value: { ...value, state },
    roster,
    hasLater,
    areEditsLost: areLost,
  };
}

/** Whether results or edits came after the day that is on the page. */
export const isDayFollowedByEdits = (): boolean =>
  held?.day !== undefined && copyWithoutDay(held.value, held.day).hasLater;

/**
 * Puts aside, before a write for `nextCampaignId`, what that write would lose.
 * If another window's edits cannot be put aside, they stay in the storage, and
 * this page keeps in memory what it was about to write. It returns false when
 * that is no edit of its own: a trade that waits, or what the server has. For
 * an edit it throws that the storage is full.
 * - what this window has of the campaign it leaves, from its own memory. Edits
 *   the server refused count too: the player has not decided about them yet.
 *   They go under those of a later writer;
 * - the stored copy, if another window wrote unsaved edits there. That is the
 *   newer one when both are of the same campaign.
 */
function keepUnsavedCopies(
  nextCampaignId: string | null,
  writer = read<IWriter>(WRITER_KEY),
  next?: IPersistedCampaign,
  required = false,
): boolean {
  const left = held?.value.state.campaign?.id;
  const sentSave = held?.sentSave;
  if (held && left && left !== nextCampaignId) {
    const { window, day } = held;
    const {
      value: last,
      roster,
      areEditsLost,
    } = day
      ? copyWithoutDay(held.value, day)
      : { value: held.value, roster: heldRoster, areEditsLost: false };
    if (day) day.areEditsLost = areEditsLost;
    const value = { ...last, state: leftCopy(last.state) };
    if (!required) held = null;
    // A later writer may already have left this campaign too. Its copy
    // comes before an older window's memory, which it can have put aside.
    const current = writer?.campaignId === left && isOwn(writer);
    const others = copiesOf(left).filter((copy) => copy.window !== window);
    const kept = others.length < copiesOf(left).length;
    if (isUnsaved(value.state) && (current || !kept)) {
      const copy = {
        window,
        campaign: JSON.stringify(value),
        roster,
        ...(current && !day && { stamp: writer.stamp }),
        // The save of a day is not in the copy from before that day.
        ...(!day && sentSave && { sentSave }),
      };
      const all = current ? [copy, ...others] : [...others, copy];
      try {
        putAside(left, all, required);
      } catch (error) {
        if (required) throw error;
        logger.warn('An unsaved campaign copy could not be kept', error);
      }
    }
  }
  if (!hasOtherEdits(writer)) return true;
  // Before a load, those of the campaign to open are not lost: it opens them.
  if (required && writer.campaignId === nextCampaignId) return true;
  const part =
    writer.campaignId === nextCampaignId
      ? unsavedPart(nextCampaignId, next)
      : 'other';
  try {
    return keepOtherEdits(writer, part, required);
  } catch (error) {
    if (part === 'edits' || part === 'other') throw error;
    logger.warn('An unsaved campaign copy could not be kept', error);
    return false;
  }
}

/** The storage does not have the campaign on the page. */
let campaignMissing = false;
/** The last write it refused, of the campaign or of the roster. */
let lastRefusal: unknown;

/** Whether the shared copy already has the campaign whose write was refused: a
 * change was taken back, or only the note of its writer did not fit. */
function holdsCampaign({ campaign }: IPersistedCampaign): boolean {
  const stored = lifecycleAwareStorage.getItem(CAMPAIGN_STORE_PERSIST_NAME) as
    | string
    | null;
  return !!stored?.includes(`"campaign":${JSON.stringify(campaign)}`);
}

/** Unsaved changes are only on this page while either key lacks them. */
function noteWhereEditsAre(): void {
  const state = held?.value.state;
  const onlyHere =
    !!state && isUnsaved(state) && (campaignMissing || isRosterMissing());
  noteEditOnlyHere(onlyHere ? (state.campaign?.id ?? null) : null, {
    full: isStorageFull(lastRefusal),
    otherWindow: hasOtherEdits(read<IWriter>(WRITER_KEY)),
  });
}

/** Keep the only copy before a create or load can replace it. A failure
 * leaves this page's campaign and roster in place for the player to save. */
export function keepUnsavedCopiesBefore(nextCampaignId: string): void {
  keepUnsavedCopies(nextCampaignId, undefined, undefined, true);
}

/** Notes this window as the writer of the campaign it just stored. */
function noteCampaignWrite(state: IPersistedCampaign): void {
  const last = read<IWriter>(WRITER_KEY);
  const campaignId = state.campaign?.id ?? null;
  const unsaved = isUnsaved(state);
  if (campaignId !== null && last && last.window !== thisWindow && isOwn(last))
    takeOverUnsavedCopy(campaignId);
  write(WRITER_KEY, {
    window: thisWindow,
    stamp: newId(),
    campaignId,
    unsaved,
    sentSave: provableSave(),
    rosterWindow:
      last === null || (isOwn(last) && last.rosterWindow === last.window)
        ? thisWindow
        : last.rosterWindow,
  } satisfies IWriter);
  // A copy stored as kept has the trades of the one put aside before it.
  if (
    campaignId !== null &&
    (unsaved === false ||
      (unsaved && (state.keptHostTrade || ownCopyUnderTrade(campaignId))))
  )
    dropOwnUnsavedCopy(campaignId);
}

/** Whether this window's edits are in a copy put aside, also after a reload. */
const isOwnCopy = (copy: IUnsavedCopy): boolean =>
  copy.window === thisWindow || copy.window === inherited?.window;

/** Whether this page has put aside its own copy of a campaign it left. */
export const hasLeftCopy = (campaignId: string): boolean =>
  copiesOf(campaignId).some((copy) => copy.window === thisWindow);

/** A previous writer can still be editing in its own window. Only a copy we
 * actually took over, or the very one we started from, belongs to us now. */
const isHeldHere = (copy: IUnsavedCopy): boolean =>
  copy.window === thisWindow ||
  (copy.stamp !== undefined && copy.stamp === startedFrom);

function dropOwnUnsavedCopy(campaignId: string): void {
  changeCopies(campaignId, (copy) => (isHeldHere(copy) ? null : copy));
}

/** This page goes on with a copy of another window. That one leaves the copies
 * put aside. This page's own of before stays, as one it does not have open. */
function openCopyOf(campaignId: string, window: string): void {
  changeCopies(campaignId, (copy) => {
    if (copy.window === window) return null;
    return copy.window === thisWindow ? { ...copy, window: newId() } : copy;
  });
  startedFrom = undefined;
}

/**
 * The first write after a reload: a copy put aside with the edits of the page
 * before belongs to this one from now on, also after the next reload.
 */
function takeOverUnsavedCopy(campaignId: string): void {
  changeCopies(campaignId, (copy) =>
    isOwnCopy(copy) ? { ...copy, window: thisWindow } : copy,
  );
}

/**
 * The campaign store's storage: `changedStateStorage`, with writers noted and
 * with what the campaign says of the roster stored beside it. The writer is
 * noted on every `set`, also when the campaign needs no write: that is where a
 * storage that takes nothing more shows.
 */
export function campaignWindowStorage<S extends IPersistedCampaign>():
  | PersistStorage<S>
  | undefined {
  const storage = changedStateStorage<S>();
  const activity = createActivityWriter<S>();
  return (
    storage && {
      ...storage,
      getItem: (name) => {
        const stored = storage.getItem(name);
        if (stored instanceof Promise) return stored;
        const visible = readableCopy(stored);
        noteReadRosterLag(visible?.state.rosterLag);
        activity.read(visible?.state);
        const writer = read<IWriter>(WRITER_KEY);
        held = visible && {
          value: visible,
          // Only with the roster it was written with.
          sentSave:
            writer &&
            isOwn(writer) &&
            writer.rosterWindow === writer.window &&
            writer.campaignId === visible.state.campaign?.id &&
            !visible.state.rosterLag
              ? writer.sentSave
              : undefined,
          reopenedTrade: visible.state.keptHostTrade === true,
          window: writer?.window ?? thisWindow,
        };
        return visible;
      },
      setItem: (name, value) => {
        if (typeof window === 'undefined') return;
        const writer = read<IWriter>(WRITER_KEY);
        const foreign = writer && !isOwn(writer);
        const state = activity.prepare(
          value.state,
          foreign ? sharedLog : undefined,
        );
        const marker = held?.value.state.pendingWrite;
        const copy = { ...value, state: storedCopy(state, held?.value.state) };
        const id = state.campaign?.id ?? null;
        keepEarlierTrade(id, writer);
        let publish = false;
        let refusal: unknown;
        try {
          publish = keepUnsavedCopies(id, writer, copy.state);
          // A different writer's roster can be wrong even for the same campaign.
          // Retry until this window publishes both keys. Putting the other copy
          // aside clears its unsaved flag even if our roster write then fails.
          if (
            publish &&
            foreign &&
            writer.campaignId === id &&
            id &&
            heldRoster &&
            rosterOwner(heldRoster) === id
          )
            writeRoster(CAMPAIGN_ROSTER_STORE_NAME, heldRoster);
        } catch (error) {
          refusal = error;
        }
        if (tradeAlone?.editSeq !== undefined && !isUnsaved(copy.state))
          tradeAlone = null;
        held = {
          value: copy,
          sentSave: keepsHostBase(state, held?.value.state)
            ? held?.sentSave
            : undefined,
          window: thisWindow,
          reopenedTrade:
            held?.reopenedTrade && copy.state.keptHostTrade === true,
          ...(dayUnderWay?.isOnPage() && { day: dayUnderWay }),
        };
        if (
          copy.state.pendingTradeBase !== undefined &&
          copy.state.pendingWrite !== marker
        )
          noteSaveOverCopy(copy.state);
        try {
          if (refusal) throw refusal;
          if (publish) {
            void storage.setItem(name, copy);
            activity.written(value.state, state);
            noteCampaignWrite(copy.state);
          }
          campaignMissing = false;
        } catch (error) {
          campaignMissing = !holdsCampaign(copy.state);
          lastRefusal = error;
          throw error;
        } finally {
          if (isUnsaved(copy.state) === false) noteRosterSaved();
          noteWhereEditsAre();
        }
      },
    }
  );
}

/** The roster store's storage. */
export const rosterWindowStorage: StateStorage = {
  ...clientSafeStorage,
  getItem: (name) => {
    const writer = read<IWriter>(WRITER_KEY);
    // The roster can hydrate before the campaign. Neither may expose a speculative hire.
    heldRoster = writer?.unsaved === null ? null : storedRoster(writer, name);
    return heldRoster;
  },
  setItem: (name, value) => {
    if (typeof window === 'undefined') return;
    const campaignId = rosterOwner(value) ?? null;
    const writer = read<IWriter>(WRITER_KEY);
    keepEarlierTrade(campaignId, writer);
    let publish = false;
    try {
      publish = keepUnsavedCopies(campaignId, writer);
      if (publish) writeRoster(name, value);
    } catch (error) {
      lastRefusal = error;
      throw error;
    } finally {
      heldRoster = value;
      if (!publish) noteRosterWrite(false);
      noteWhereEditsAre();
    }
  },
};

/** The campaign and roster writers have already made room for this copy. */
function writeRoster(name: string, value: string): void {
  try {
    clientSafeStorage.setItem(name, value);
  } catch (error) {
    // A change that is taken back can be stored already.
    noteRosterWrite(clientSafeStorage.getItem(name) === value);
    throw error;
  }
  noteRosterWrite(true);
  const writer = read<IWriter>(WRITER_KEY);
  if (writer && writer.rosterWindow !== thisWindow) {
    write(WRITER_KEY, { ...writer, rosterWindow: thisWindow });
  }
}

/**
 * Whether the roster this document started from was written by another window
 * than its campaign, so that the two may not belong together.
 */
export function startedWithForeignRoster(): boolean {
  return inherited !== null && inherited.rosterWindow !== inherited.window;
}

/** The browser shares one activity log across all campaigns. */
const sharedLog = () =>
  read<StorageValue<IPersistedActivity>>(
    CAMPAIGN_STORE_PERSIST_NAME,
    lifecycleAwareStorage,
  )?.state?.activityLog;

/**
 * Goes on with the edits of `campaignId` that another window left in the shared
 * copy, as a new page does that starts from it. They stay where they are, so
 * this needs no room. A spare copy of that same window is older and goes, which
 * makes room for its roster. Those of any other window stay: also this page's
 * own of before, which is no longer what this page has open.
 */
function takeOverSharedCopy(campaignId: string, writer: IWriter): void {
  const roster = storedRoster(writer);
  write(WRITER_KEY, {
    ...writer,
    window: thisWindow,
    rosterWindow: thisWindow,
    // Its page can still be open and answer for that save itself.
    sentSave: undefined,
  } satisfies IWriter);
  // What this page has of the campaign it leaves.
  keepUnsavedCopies(campaignId);
  openCopyOf(campaignId, writer.window);
  if (
    roster !== null &&
    roster !== clientSafeStorage.getItem(CAMPAIGN_ROSTER_STORE_NAME)
  )
    clientSafeStorage.setItem(CAMPAIGN_ROSTER_STORE_NAME, roster);
}

/**
 * Makes the unsaved edits of `campaignId` the open ones and runs `rehydrate`,
 * which reads both stores back. Those in the shared copy are the newest; else
 * the newest copy put aside becomes the stored one again. Older ones of other
 * windows wait for the next time. False when there are none,
 * or when this page still shows a later trade made on them.
 */
export function restoreUnsavedCopy(
  campaignId: string,
  rehydrate: () => void,
): boolean {
  const open = held?.value.state;
  if (
    open?.campaign?.id === campaignId &&
    open.keptHostTrade &&
    open.pendingTradeBase !== undefined
  )
    return false;
  const writer = read<IWriter>(WRITER_KEY);
  if (writer && foreignEdits(writer, campaignId)) {
    takeOverSharedCopy(campaignId, writer);
    rehydrate();
    return true;
  }
  if (clientSafeStorage.getItem(unsavedKey(campaignId)) === null) return false;
  // Unsaved edits may be stored now; they go aside in turn. Those of this very
  // campaign are newer than the copy put aside before, and take its place.
  keepUnsavedCopies(null, undefined, undefined, true);
  const [copy] = copiesOf(campaignId);
  if (!copy) return false;
  const campaign = restoreActivity(campaignId, copy.campaign, sharedLog);
  if (campaign === null) return false;
  lifecycleAwareStorage.setItem(CAMPAIGN_STORE_PERSIST_NAME, campaign);
  if (copy.roster !== null) {
    clientSafeStorage.setItem(CAMPAIGN_ROSTER_STORE_NAME, copy.roster);
  }
  write(WRITER_KEY, {
    window: thisWindow,
    stamp: newId(),
    campaignId,
    unsaved: true,
    rosterWindow: thisWindow,
  } satisfies IWriter);
  openCopyOf(campaignId, copy.window);
  rehydrate();
  // Another window's copy can hold other edits: it proves nothing here.
  if (isOwnCopy(copy) && held?.value.state.campaign?.id === campaignId)
    setSentSave(copy.sentSave);
  return true;
}

/**
 * The open campaign owes the server nothing any more, but does not fit in the
 * browser storage, which still holds an older copy of it that says it does.
 * Takes that claim out of the older copy, so that the next page opens the
 * server's campaign instead of asking which of the two to keep. Only for a copy
 * this window wrote or started from: its edits are in the open campaign.
 * A refused trade can leave the stored copy at the server's revision with
 * the wrong balance. In that case even its cache key must not be trusted.
 */
export function clearStoredClaim(
  campaignId: string,
  claim: 'pending' | 'pending-and-cache' = 'pending',
): void {
  const writer = read<IWriter>(WRITER_KEY);
  if (!writer || !isOwn(writer) || writer.campaignId !== campaignId) return;
  const raw = lifecycleAwareStorage.getItem(CAMPAIGN_STORE_PERSIST_NAME) as
    | string
    | null;
  const copy = JSON.parse(raw ?? 'null') as {
    state?: IPersistedCampaign;
  } | null;
  if (copy?.state?.campaign?.id !== campaignId) return;
  if (claim === 'pending' && !copy.state.pendingWrite && !copy.state.hostEdits)
    return;
  const state = {
    ...copy.state,
    pendingWrite: null,
    hostEdits: undefined,
    ...(claim === 'pending-and-cache' && { cachedCampaignKey: null }),
  };
  writeIfRoom(() => {
    lifecycleAwareStorage.setItem(
      CAMPAIGN_STORE_PERSIST_NAME,
      JSON.stringify({ ...copy, state }),
    );
    write(WRITER_KEY, {
      ...writer,
      unsaved: false,
      ...(claim === 'pending-and-cache' && { refused: false }),
    });
  });
}

/**
 * Whether the copy that opening a campaign brings back is of another window.
 * With the campaign open and `owesNothing` unsaved, each copy put aside is.
 */
export function bringsBackOtherWindow(
  campaignId: string,
  owesNothing: boolean | null,
): boolean {
  if (isBehindOtherWindow(campaignId)) return true;
  const [newest] = copiesOf(campaignId);
  return !!newest && (owesNothing ?? !isOwnCopy(newest));
}

/** Whether another window's edits of a campaign are the latest ones stored. */
export const isBehindOtherWindow = (campaignId: string): boolean =>
  foreignEdits(read<IWriter>(WRITER_KEY), campaignId);

/**
 * Whether the browser storage holds edits of a campaign that the server has not
 * taken and this window does not hold.
 */
export function holdsForeignEdits(campaignId: string): boolean {
  return isBehindOtherWindow(campaignId) || copiesOf(campaignId).length > 0;
}

/** After another window takes over, a failed creation cannot restore the
 * previous campaign over that window's copy, even if it saved its edits. */
export function canUndoCampaignCreation(campaignId: string): boolean {
  const writer = read<IWriter>(WRITER_KEY);
  return (
    (!writer || (writer.campaignId === campaignId && isOwn(writer))) &&
    clientSafeStorage.getItem(unsavedKey(campaignId)) === null
  );
}

/** What the campaign list shows of a campaign put aside that is not on it. */
export interface IKeptCampaign {
  readonly id: string;
  readonly name: string;
  readonly factionId: string;
  readonly currentDate: Date;
  readonly legacyUnadopted: true;
}

/** The campaigns whose copies are put aside in this browser. */
export function keptCampaigns(): readonly IKeptCampaign[] {
  if (typeof window === 'undefined') return [];
  return Object.keys(window.localStorage)
    .filter((key) => key.startsWith(UNSAVED_COPY_PREFIX))
    .flatMap((key) => {
      try {
        const { campaign } = read<IUnsavedCopy>(key)!;
        const { state } = JSON.parse(campaign) as {
          state: {
            campaign: Omit<IKeptCampaign, 'currentDate'> & {
              currentDate: string;
            };
          };
        };
        const { id, name, factionId, currentDate } = state.campaign;
        if (
          typeof id !== 'string' ||
          !id ||
          key !== unsavedKey(id) ||
          typeof name !== 'string' ||
          typeof factionId !== 'string' ||
          typeof currentDate !== 'string'
        )
          return [];
        return [
          {
            id,
            name,
            factionId,
            currentDate: new Date(currentDate),
            legacyUnadopted: true,
          },
        ];
      } catch {
        // One that cannot be read must not hide the others.
        return [];
      }
    });
}

/** Deletes every copy put aside for a campaign. */
export function forgetUnsavedCopy(campaignId: string): void {
  clientSafeStorage.removeItem(unsavedKey(campaignId));
}

export interface ICopyAtSave extends Pick<
  IPendingWrite,
  'baseVersion' | 'editSeq'
> {
  readonly campaign: IPersistedCampaign['campaign'];
  readonly roster: string | null;
  /** Names this save of a host. See `followsSave`. */
  readonly save?: string;
}

/**
 * Keep the browser values from the instant the save takes its copy. Two
 * windows can have the same edit counter, and a conflict keeps its original
 * marker through later edits. Compare the contents only on a late answer.
 */
export function copyAtSave(baseVersion: number, editSeq: number): ICopyAtSave {
  const campaign = held?.value.state.campaign;
  const save = campaign?.coopSession?.mode === 'host' ? newId() : undefined;
  setSentSave(save === undefined ? undefined : { name: save });
  return { baseVersion, editSeq, campaign, roster: heldRoster, save };
}

/**
 * Whether the open copy is the one `sent` took, with nothing but edits since. A
 * host has no solo pending-write marker to tell this after a late answer. The
 * mark stays with the copy while it is put aside, brought back or read again on
 * the same row. Another row, another room and another window do not have it.
 */
export const followsSave = (
  campaignId: string,
  { save }: ICopyAtSave,
): boolean =>
  save !== undefined &&
  held?.sentSave?.name === save &&
  held.value.state.campaign?.id === campaignId;

/** The save a read can prove for the open copy. A day or a trade that is still
 * being settled answers for its own save. */
const provableSave = (): ISentHostSave | undefined =>
  held?.day || held?.value.state.pendingTradeBase !== undefined
    ? undefined
    : held?.sentSave;

/** Also in the note beside the stored copy, for the page after a reload. */
function setSentSave(sentSave: ISentHostSave | undefined): void {
  if (!held || held.sentSave === sentSave) return;
  held = { ...held, sentSave };
  const writer = read<IWriter>(WRITER_KEY);
  if (
    !writer ||
    !isOwn(writer) ||
    writer.campaignId !== held.value.state.campaign?.id
  )
    return;
  // The storage can lack edits that were sent. It then proves nothing.
  const stored =
    campaignMissing || isRosterMissing() ? undefined : provableSave();
  if (writer.sentSave || stored?.proof)
    writeIfRoom(() => write(WRITER_KEY, { ...writer, sentSave: stored }));
}

/** The save named `save` leaves now. Its page can close before the answer. */
export function noteSentSave(save: string, proof: IHostSaveProof): void {
  if (held?.sentSave?.name === save) setSentSave({ name: save, proof });
}

/** The unanswered save that the copy a load of this campaign opens goes on
 * from: the open copy, or else the newest one put aside, if it is our own. */
export function sentSaveOf(campaignId: string): ISentHostSave | undefined {
  if (held?.value.state.campaign?.id === campaignId) return provableSave();
  const [copy] = copiesOf(campaignId);
  return copy && isOwnCopy(copy) ? copy.sentSave : undefined;
}

/** The page took the roster of a row, with or without its campaign: what it has
 * now is not what was sent. */
export function forgetSentSave(): void {
  setSentSave(undefined);
}

/** The server has not stored this save as it was sent, and never will. */
export function forgetRefusedSave(
  campaignId: string,
  { save }: ICopyAtSave,
): void {
  if (save === undefined) return;
  if (held?.sentSave?.name === save) setSentSave(undefined);
  changeCopies(campaignId, (copy) =>
    copy.sentSave?.name === save ? { ...copy, sentSave: undefined } : copy,
  );
}

/**
 * The server stored a save this window sent before it opened another campaign.
 * The copy put aside goes, unless it holds an edit newer than that save. A copy
 * the server did not have before says nothing about its edits: `later` is then
 * the marker of an edit made since, and `key` names the record it is based on.
 * A host's copy goes on from that record too when it `landed`: the server has
 * just what was sent, as the next version.
 */
export function noteEditsSaved(
  campaignId: string,
  sent: ICopyAtSave,
  key: ICampaignCacheKey,
  later: IPendingWrite | null,
  landed: boolean,
): void {
  const copy = copiesOf(campaignId).find(isOwnCopy);
  if (!copy) return;
  const settle = (settled: IUnsavedCopy | null) =>
    changeCopies(campaignId, (other) =>
      other.window === copy.window ? settled : other,
    );
  const stored = parseCopy<StorageValue<IPersistedCampaign>>(copy.campaign);
  if (stored?.state?.campaign?.id !== campaignId) return;
  const marker = stored.state.pendingWrite;
  if (!marker && later && copy.window === thisWindow) {
    const state = {
      ...stored.state,
      cachedCampaignKey: key,
      pendingWrite: later,
    };
    settle({ ...copy, campaign: JSON.stringify({ ...stored, state }) });
  } else if (
    (!marker ||
      (marker.baseVersion === sent.baseVersion &&
        marker.editSeq === sent.editSeq)) &&
    sent.campaign?.id === campaignId &&
    sent.roster === copy.roster &&
    JSON.stringify(sent.campaign) === JSON.stringify(stored.state.campaign)
  ) {
    settle(null);
  } else if (landed && sent.save && copy.sentSave?.name === sent.save) {
    // A trade that was kept undecided is in the record as well. A choice between
    // the copy and that record is no longer needed.
    const { keptHostTrade: _, ...rest } = stored.state;
    const state = {
      ...rest,
      cachedCampaignKey: key,
      ...(marker?.review && { pendingWrite: null }),
    };
    settle({
      ...copy,
      sentSave: undefined,
      campaign: JSON.stringify({ ...stored, state }),
    });
  }
}

/**
 * The server refused this window's edits and the window says so. They can no
 * longer be saved, so no other window needs to keep them. This one still does
 * when it opens another campaign.
 */
export function noteEditsRefused(campaignId: string): void {
  const writer = read<IWriter>(WRITER_KEY);
  if (writer?.unsaved && isOwn(writer) && writer.campaignId === campaignId) {
    write(WRITER_KEY, { ...writer, unsaved: false });
  }
  dropOwnUnsavedCopy(campaignId);
}
