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
 */
import type {
  PersistStorage,
  StateStorage,
  StorageValue,
} from 'zustand/middleware';

import type { IPendingWrite } from '@/lib/campaign/persistence/campaignPendingWrite';

import { CAMPAIGN_STORE_PERSIST_NAME } from '@/lib/campaign/persistence/lifecycleStorage';
import { CAMPAIGN_ROSTER_STORE_NAME } from '@/services/persistence/browserStoreNames';
import { changedStateStorage } from '@/stores/utils/changedStateStorage';
import {
  clientSafeStorage,
  writeIfRoom,
} from '@/stores/utils/clientSafeStorage';
import { lifecycleAwareStorage } from '@/stores/utils/lifecycleAwareStorage';
import { logger } from '@/utils/logger';

import {
  noteReadRosterLag,
  noteRosterWrite,
  rosterCopyLag,
  type RosterCopyLag,
} from './storedRosterCopy';

const WRITER_KEY = 'open-campaign-writer';
const UNSAVED_COPY_PREFIX = 'unsaved-campaign-';

/** Who wrote the two shared keys last. */
interface IWriter {
  readonly window: string;
  /** New with every campaign write, so a reader can tell its copy is current. */
  readonly stamp: string;
  readonly campaignId: string | null;
  /** The copy holds what the server has not: edits, or the whole campaign. */
  readonly unsaved: boolean;
  /** The window that wrote the roster key last. */
  readonly rosterWindow: string;
}

interface IUnsavedCopy {
  readonly window: string;
  readonly campaign: string;
  readonly roster: string | null;
}

/** The parts of the persisted campaign state this module reads. */
interface IPersistedCampaign {
  readonly campaign?: {
    readonly id: string;
    readonly coopSession?: { readonly mode: string };
  } | null;
  /** The server's record this copy started from; none when it has none. */
  readonly cachedCampaignKey?: object | null;
  readonly pendingWrite?: Pick<
    IPendingWrite,
    'campaignId' | 'baseVersion' | 'editSeq'
  > | null;
  /** See storedRosterCopy; absent when the stored roster is up to date. */
  readonly rosterLag?: RosterCopyLag;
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

function read<T>(key: string): T | null {
  try {
    return parseCopy<T>(clientSafeStorage.getItem(key));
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

/** The campaign state this document read or wrote last, and who wrote it. */
let held: {
  readonly value: StorageValue<IPersistedCampaign>;
  readonly window: string;
} | null = null;

/** The roster text this document read or wrote last. */
let heldRoster: string | null = null;

const unsavedKey = (campaignId: string): string =>
  `${UNSAVED_COPY_PREFIX}${campaignId}`;

/** Whether a copy holds what the server has not: edits, or the whole campaign. */
function isUnsaved({
  campaign,
  cachedCampaignKey,
  pendingWrite,
}: IPersistedCampaign): boolean {
  if (!campaign) return false;
  // A guest's copy is only a view of what the host has.
  const onlyHere = !cachedCampaignKey && campaign.coopSession?.mode !== 'guest';
  return onlyHere || pendingWrite?.campaignId === campaign.id;
}

/** Puts a copy aside; false when the storage takes nothing more. */
function putAside(campaignId: string, copy: IUnsavedCopy): boolean {
  try {
    write(unsavedKey(campaignId), copy);
    return true;
  } catch (error) {
    // Storage is full: the write that follows matters more than the old copy.
    logger.warn('An unsaved campaign copy could not be kept', error);
    return false;
  }
}

/** The campaign a stored roster text belongs to. */
const rosterOwner = (text: string): string | null | undefined =>
  (JSON.parse(text) as { state?: { campaignId?: string | null } }).state
    ?.campaignId;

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
  if (
    !writer?.unsaved ||
    !writer.campaignId ||
    writer.rosterWindow === writer.window
  )
    return roster;
  const belongs = (text?: string | null): text is string => {
    try {
      return !!text && rosterOwner(text) === writer.campaignId;
    } catch {
      // An unreadable shared roster must not hide a usable one put aside.
      return false;
    }
  };
  if (belongs(roster)) return roster;
  const kept = read<IUnsavedCopy>(unsavedKey(writer.campaignId))?.roster;
  return belongs(kept) ? kept : null;
}

/**
 * Puts aside, before a write for `nextCampaignId`, what that write would lose:
 * - what this window has of the campaign it leaves, from its own memory. Edits
 *   the server refused count too: the player has not decided about them yet;
 * - the stored copy, if another window wrote unsaved edits there. That is the
 *   newer one when both are of the same campaign.
 */
function keepUnsavedCopies(nextCampaignId: string | null): void {
  const writer = read<IWriter>(WRITER_KEY);
  const left = held?.value.state.campaign?.id;
  if (held && left && left !== nextCampaignId) {
    const { value, window } = held;
    held = null;
    // A later writer may already have left this campaign too. Its copy
    // wins over an older window's memory.
    const current = writer?.campaignId === left && isOwn(writer);
    if (
      isUnsaved(value.state) &&
      (current || clientSafeStorage.getItem(unsavedKey(left)) === null)
    )
      putAside(left, {
        window,
        campaign: JSON.stringify(value),
        roster: heldRoster,
      });
  }
  if (!writer?.unsaved || writer.campaignId === null || isOwn(writer)) return;
  const campaign = lifecycleAwareStorage.getItem(CAMPAIGN_STORE_PERSIST_NAME) as
    | string
    | null;
  if (campaign === null) return;
  const roster = storedRoster(writer);
  if (putAside(writer.campaignId, { window: writer.window, campaign, roster }))
    write(WRITER_KEY, { ...writer, unsaved: false });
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
    rosterWindow:
      last === null || (isOwn(last) && last.rosterWindow === last.window)
        ? thisWindow
        : last.rosterWindow,
  } satisfies IWriter);
  if (campaignId !== null && !unsaved) dropOwnUnsavedCopy(campaignId);
}

/** Whether this window's edits are in a copy put aside, also after a reload. */
const isOwnCopy = (copy: IUnsavedCopy | null): copy is IUnsavedCopy =>
  copy !== null &&
  (copy.window === thisWindow || copy.window === inherited?.window);

/** A previous writer can still be editing in its own window. Only a copy
 * we actually took over belongs to us now. */
function dropOwnUnsavedCopy(campaignId: string): void {
  if (read<IUnsavedCopy>(unsavedKey(campaignId))?.window === thisWindow)
    forgetUnsavedCopy(campaignId);
}

/**
 * The first write after a reload: a copy put aside with the edits of the page
 * before belongs to this one from now on, also after the next reload.
 */
function takeOverUnsavedCopy(campaignId: string): void {
  const copy = read<IUnsavedCopy>(unsavedKey(campaignId));
  if (isOwnCopy(copy)) putAside(campaignId, { ...copy, window: thisWindow });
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
  return (
    storage && {
      ...storage,
      getItem: (name) => {
        const stored = storage.getItem(name);
        if (!(stored instanceof Promise)) {
          noteReadRosterLag(stored?.state.rosterLag);
          held = stored && {
            value: stored,
            window: read<IWriter>(WRITER_KEY)?.window ?? thisWindow,
          };
        }
        return stored;
      },
      setItem: (name, value) => {
        if (typeof window === 'undefined') return;
        keepUnsavedCopies(value.state.campaign?.id ?? null);
        // The lag is no store field. The new object it makes is always written,
        // and so is the first one without it.
        const rosterLag = rosterCopyLag();
        const copy = rosterLag
          ? { ...value, state: { ...value.state, rosterLag } }
          : value;
        held = { value: copy, window: thisWindow };
        void storage.setItem(name, copy);
        noteCampaignWrite(value.state);
      },
    }
  );
}

/** The roster store's storage. */
export const rosterWindowStorage: StateStorage = {
  ...clientSafeStorage,
  getItem: (name) => {
    heldRoster = storedRoster(read<IWriter>(WRITER_KEY), name);
    return heldRoster;
  },
  setItem: (name, value) => {
    if (typeof window === 'undefined') return;
    keepUnsavedCopies(rosterOwner(value) ?? null);
    heldRoster = value;
    try {
      clientSafeStorage.setItem(name, value);
    } catch (error) {
      noteRosterWrite(false);
      throw error;
    }
    noteRosterWrite(true);
    const writer = read<IWriter>(WRITER_KEY);
    if (writer && writer.rosterWindow !== thisWindow) {
      write(WRITER_KEY, { ...writer, rosterWindow: thisWindow });
    }
  },
};

/**
 * Whether the roster this document started from was written by another window
 * than its campaign, so that the two may not belong together.
 */
export function startedWithForeignRoster(): boolean {
  return inherited !== null && inherited.rosterWindow !== inherited.window;
}

/**
 * Makes the copy put aside for `campaignId` the stored one again and runs
 * `rehydrate`, which reads both stores back. False when there is none.
 */
export function restoreUnsavedCopy(
  campaignId: string,
  rehydrate: () => void,
): boolean {
  if (clientSafeStorage.getItem(unsavedKey(campaignId)) === null) return false;
  // Unsaved edits may be stored now; they go aside in turn. Those of this very
  // campaign are newer than the copy put aside before, and take its place.
  keepUnsavedCopies(null);
  const copy = read<IUnsavedCopy>(unsavedKey(campaignId));
  if (copy === null) return false;
  lifecycleAwareStorage.setItem(CAMPAIGN_STORE_PERSIST_NAME, copy.campaign);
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
  forgetUnsavedCopy(campaignId);
  rehydrate();
  return true;
}

/**
 * The open campaign owes the server nothing any more, but does not fit in the
 * browser storage, which still holds an older copy of it that says it does.
 * Takes that claim out of the older copy, so that the next page opens the
 * server's campaign instead of asking which of the two to keep. Only for a copy
 * this window wrote or started from: its edits are in the open campaign.
 */
export function clearStoredClaim(campaignId: string): void {
  const writer = read<IWriter>(WRITER_KEY);
  if (!writer || !isOwn(writer) || writer.campaignId !== campaignId) return;
  const raw = lifecycleAwareStorage.getItem(CAMPAIGN_STORE_PERSIST_NAME) as
    | string
    | null;
  const copy = JSON.parse(raw ?? 'null') as {
    state?: IPersistedCampaign;
  } | null;
  if (!copy?.state?.pendingWrite || copy.state.campaign?.id !== campaignId)
    return;
  writeIfRoom(() => {
    lifecycleAwareStorage.setItem(
      CAMPAIGN_STORE_PERSIST_NAME,
      JSON.stringify({ ...copy, state: { ...copy.state, pendingWrite: null } }),
    );
    write(WRITER_KEY, { ...writer, unsaved: false });
  });
}

/**
 * Whether the browser storage holds edits of a campaign that the server has not
 * taken and this window does not hold.
 */
export function holdsForeignEdits(campaignId: string): boolean {
  const writer = read<IWriter>(WRITER_KEY);
  return (
    (writer?.unsaved === true &&
      writer.campaignId === campaignId &&
      !isOwn(writer)) ||
    clientSafeStorage.getItem(unsavedKey(campaignId)) !== null
  );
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

/** Deletes the copy put aside for a campaign. */
export function forgetUnsavedCopy(campaignId: string): void {
  clientSafeStorage.removeItem(unsavedKey(campaignId));
}

export interface ICopyAtSave extends Pick<
  IPendingWrite,
  'baseVersion' | 'editSeq'
> {
  readonly campaign: IPersistedCampaign['campaign'];
  readonly roster: string | null;
}

/**
 * Keep the browser values from the instant the save takes its copy. Two
 * windows can have the same edit counter, and a conflict keeps its original
 * marker through later edits. Compare the contents only on a late answer.
 */
export function copyAtSave(baseVersion: number, editSeq: number): ICopyAtSave {
  return {
    baseVersion,
    editSeq,
    campaign: held?.value.state.campaign,
    roster: heldRoster,
  };
}

/**
 * The server stored a save this window sent before it opened another campaign.
 * The copy put aside goes, unless it holds an edit newer than that save. A copy
 * the server did not have before says nothing about its edits: `later` is then
 * the marker of an edit made since, and `key` names the record it is based on.
 */
export function noteEditsSaved(
  campaignId: string,
  sent: ICopyAtSave,
  key: object,
  later: IPendingWrite | null,
): void {
  const copy = read<IUnsavedCopy>(unsavedKey(campaignId));
  if (!isOwnCopy(copy)) return;
  const stored = parseCopy<StorageValue<IPersistedCampaign>>(copy.campaign);
  if (stored?.state?.campaign?.id !== campaignId) return;
  const marker = stored.state.pendingWrite;
  if (!marker && later && copy.window === thisWindow) {
    const state = {
      ...stored.state,
      cachedCampaignKey: key,
      pendingWrite: later,
    };
    putAside(campaignId, {
      ...copy,
      campaign: JSON.stringify({ ...stored, state }),
    });
  } else if (
    (!marker ||
      (marker.baseVersion === sent.baseVersion &&
        marker.editSeq === sent.editSeq)) &&
    sent.campaign?.id === campaignId &&
    sent.roster === copy.roster &&
    JSON.stringify(sent.campaign) === JSON.stringify(stored.state.campaign)
  ) {
    forgetUnsavedCopy(campaignId);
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
