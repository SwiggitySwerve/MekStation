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
 * the last one are unsaved, or while the server does not have it at all.
 */
import type { PersistStorage, StateStorage } from 'zustand/middleware';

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
  /** The server refused those edits, so only their own window keeps them. */
  readonly refused?: boolean;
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

function read<T>(key: string): T | null {
  try {
    const raw = clientSafeStorage.getItem(key) as string | null;
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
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

const unsavedKey = (campaignId: string): string =>
  `${UNSAVED_COPY_PREFIX}${campaignId}`;

/**
 * Puts the stored copy aside when a write for `nextCampaignId` would erase
 * unsaved edits that this window does not hold for that campaign.
 */
function keepUnsavedCopy(nextCampaignId: string | null): void {
  const writer = read<IWriter>(WRITER_KEY);
  if (!writer || writer.campaignId === null) return;
  const own = isOwn(writer);
  if (!writer.unsaved && !(writer.refused && own)) return;
  if (own && writer.campaignId === nextCampaignId) return;
  const campaign = lifecycleAwareStorage.getItem(CAMPAIGN_STORE_PERSIST_NAME) as
    | string
    | null;
  if (campaign === null) return;
  const copy: IUnsavedCopy = {
    window: writer.window,
    campaign,
    roster: clientSafeStorage.getItem(CAMPAIGN_ROSTER_STORE_NAME) as
      | string
      | null,
  };
  try {
    write(unsavedKey(writer.campaignId), copy);
    write(WRITER_KEY, { ...writer, unsaved: false, refused: false });
  } catch (error) {
    // Storage is full: the write that follows matters more than the old copy.
    logger.warn('An unsaved campaign copy could not be kept', error);
  }
}

/** Notes this window as the writer of the campaign it just stored. */
function noteCampaignWrite(state: IPersistedCampaign): void {
  const last = read<IWriter>(WRITER_KEY);
  const campaignId = state.campaign?.id ?? null;
  // A guest's copy is only a view of what the host has.
  const onlyHere =
    !state.cachedCampaignKey && state.campaign?.coopSession?.mode !== 'guest';
  const unsaved =
    campaignId !== null &&
    (onlyHere || state.pendingWrite?.campaignId === campaignId);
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

/** Deletes the copy put aside for a campaign if this window's edits are in it. */
function dropOwnUnsavedCopy(campaignId: string): void {
  const window = read<IUnsavedCopy>(unsavedKey(campaignId))?.window;
  if (window === thisWindow || (window && window === inherited?.window)) {
    forgetUnsavedCopy(campaignId);
  }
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
        if (!(stored instanceof Promise))
          noteReadRosterLag(stored?.state.rosterLag);
        return stored;
      },
      setItem: (name, value) => {
        if (typeof window === 'undefined') return;
        keepUnsavedCopy(value.state.campaign?.id ?? null);
        // The lag is no store field. The new object it makes is always written,
        // and so is the first one without it.
        const rosterLag = rosterCopyLag();
        void storage.setItem(
          name,
          rosterLag
            ? { ...value, state: { ...value.state, rosterLag } }
            : value,
        );
        noteCampaignWrite(value.state);
      },
    }
  );
}

/** The roster store's storage. */
export const rosterWindowStorage: StateStorage = {
  ...clientSafeStorage,
  setItem: (name, value) => {
    if (typeof window === 'undefined') return;
    const campaignId = (
      JSON.parse(value) as { state?: { campaignId?: string | null } }
    ).state?.campaignId;
    keepUnsavedCopy(campaignId ?? null);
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
  const copy = read<IUnsavedCopy>(unsavedKey(campaignId));
  if (copy === null) return false;
  // Another campaign's unsaved edits may be stored now; they go aside in turn.
  keepUnsavedCopy(null);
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
  if (claim === 'pending' && !copy.state.pendingWrite) return;
  const state = {
    ...copy.state,
    pendingWrite: null,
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

/**
 * The server stored a save this window sent before it opened another campaign.
 * The copy put aside goes, unless it holds an edit newer than that save.
 */
export function noteEditsSaved(
  campaignId: string,
  sent: Pick<IPendingWrite, 'baseVersion' | 'editSeq'>,
): void {
  const copy = read<IUnsavedCopy>(unsavedKey(campaignId));
  if (copy?.window !== thisWindow) return;
  const { state } = JSON.parse(copy.campaign) as {
    state?: IPersistedCampaign;
  };
  const marker = state?.pendingWrite;
  if (
    marker?.baseVersion === sent.baseVersion &&
    marker.editSeq === sent.editSeq
  )
    forgetUnsavedCopy(campaignId);
}

/**
 * The server refused this window's edits and the window says so. They can no
 * longer be saved, so no other window needs to keep them. This one still does
 * when it opens another campaign: its player has not decided yet.
 */
export function noteEditsRefused(campaignId: string): void {
  const writer = read<IWriter>(WRITER_KEY);
  if (writer?.unsaved && isOwn(writer) && writer.campaignId === campaignId) {
    write(WRITER_KEY, { ...writer, unsaved: false, refused: true });
  }
  dropOwnUnsavedCopy(campaignId);
}
