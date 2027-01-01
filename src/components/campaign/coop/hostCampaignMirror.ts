/**
 * What the game master's browser does with the campaign stream it publishes:
 * it folds every frame into the held cell and puts the result on the open
 * campaign. The mirror belongs to the connection, so it goes on while no page
 * shows the campaign. A fold that lacks frames takes nothing but a full
 * baseline, and what it holds waits while the campaign is not open or while it
 * would undo a change of the host not saved yet, also one made before a reload.
 * A saved row that replaces the
 * campaign and lacks events of the log, as one another tab saved can, gets
 * them back.
 */

import type { ICampaignAuthoritativeFold } from '@/lib/campaign/coop/campaignAuthoritativeFold';
import type {
  ICampaignHostFoldBinding,
  ICampaignHostFoldCell,
  SharedCampaignFunds,
} from '@/lib/campaign/coop/campaignHostFoldStore';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD,
  foldCampaignFrame,
  replacesCampaignHistory,
} from '@/lib/campaign/coop/campaignAuthoritativeFold';
import {
  claimCampaignHostFold,
  foldRevision,
} from '@/lib/campaign/coop/campaignHostFoldStore';
import {
  campaignEventFromMessage,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { projectStateOntoCampaignStore } from '@/stores/campaign/coopCampaignProjection';
import {
  hostChangedOnlyRoster,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';

import {
  foldedRevisionOf,
  refreshSavedRecordAfterCommit,
  savedRowBehindBaseline,
  tellsHostNothingNew,
} from './campaignCoopSurfaceHelpers';

interface IHostCampaignMirror {
  readonly bindPage: (
    continued: boolean,
    onNeedsBaseline?: () => void,
  ) => IHostCampaignPage;
  readonly dispose: () => void;
}

/** One page's hold on the mirror of the connection it uses. */
export interface IHostCampaignPage {
  /** The mirror lacks frames this connection had. */
  readonly behind: boolean;
  readonly release: () => void;
}

/** Whether the campaign shows the money and standings of the shared state. */
function showsShared(
  { finances, factionStandings }: ICampaign,
  state: SharedCampaignFunds,
): boolean {
  return (
    finances.balance.amount === state.balance &&
    Object.entries(state.factionStanding).every(
      ([id, regard]) => factionStandings[id]?.regard === regard,
    )
  );
}

/** The mirror of each campaign this browser hosts, by campaign id. */
const mirrors = new Map<string, IHostCampaignMirror>();

/**
 * Binds a page to the mirror of its connection, and starts one on a connection
 * without. The mirror ends with the connection and its last page.
 */
export function bindHostCampaignMirror({
  onNeedsBaseline,
  ...binding
}: ICampaignHostFoldBinding & {
  /** A server that awaits no receipts sent its baseline before we listened. */
  readonly onNeedsBaseline?: () => void;
}): IHostCampaignPage {
  const { cell, continued } = claimCampaignHostFold(binding);
  let mirror = mirrors.get(binding.campaignId);
  if (!mirror || !continued) {
    mirror?.dispose();
    mirror = startHostCampaignMirror(binding, cell);
    mirrors.set(binding.campaignId, mirror);
  }
  return mirror.bindPage(continued, onNeedsBaseline);
}

function startHostCampaignMirror(
  { campaignId, matchId, transport }: ICampaignHostFoldBinding,
  cell: ICampaignHostFoldCell,
): IHostCampaignMirror {
  let pages = 0;
  let askForBaseline: (() => void) | undefined;
  let mayAsk = cell.behind;
  const isLive = (): boolean =>
    pages > 0 || getActiveCampaignSyncTransport(matchId) === transport;
  const openCampaign = (): ICampaign | null => {
    const { campaign } = getCampaignStore().getState();
    return campaign?.id === campaignId ? campaign : null;
  };

  // The host changed money or standings since the last install, and the change
  // is not saved: installing now would undo it, even where the amounts are the
  // same, because an order can cost what the host paid. Anything else the host
  // edits stays, because an install does not write it. Money and standings that a
  // saved row put there under changes of the host are not a change of the host.
  let fromRow: ICampaign | undefined;
  /** The page has the browser's copy, and no row was read or saved yet. */
  const isUnread = (): boolean =>
    cell.isStoredCopy === true &&
    useCampaignPersistenceStore.getState().baseVersion === 0;
  /** The history went back since the earlier connection. */
  const isHistoryReplaced = (): boolean =>
    cell.heard !== undefined &&
    replacesCampaignHistory(cell.heard, cell.current);
  const wouldUndoUnsaved = (): boolean => {
    const campaign = openCampaign();
    const { state } = cell.current;
    const saves = useCampaignPersistenceStore.getState();
    // Nothing is dirty after a reload until the saved row was read. The money
    // the browser's copy was built on tells whether the host changed it since.
    // A copy that does not say waits for the row.
    const isUnreadChange =
      isUnread() &&
      campaign !== null &&
      !(cell.builtOn && showsShared(campaign, cell.builtOn));
    // Nothing was installed yet on a new connection. What the campaign was
    // built on before it tells the host's money from money they left alone,
    // unless the server went back to a history without it.
    const taken =
      cell.installed ??
      (cell.builtOn === cell.lostBase || isHistoryReplaced()
        ? undefined
        : cell.builtOn);
    return (
      (isUnreadChange || (saves.dirty && saves.campaignId === campaignId)) &&
      campaign !== null &&
      state !== null &&
      !(taken && showsShared(campaign, taken)) &&
      !(
        campaign.finances === fromRow?.finances &&
        campaign.factionStandings === fromRow.factionStandings
      )
    );
  };
  // An answer to a read or a save can overtake the frames of what it includes.
  const isOvertaken = (): boolean =>
    (cell.logHead ?? 0) > cell.current.lastSequence;
  const mustWait = (): boolean =>
    !openCampaign() ||
    cell.isApart === true ||
    isOvertaken() ||
    wouldUndoUnsaved();
  /** The last install went under an unsaved change, over this saved row. */
  let underEdit:
    | { readonly baseVersion: number; readonly serverState: boolean }
    | undefined;
  // `serverState`: a baseline or checkpoint, or the remount re-projection,
  // installs without marking dirty. A committed event's fold stays an
  // edit: a snapshot-authority row does not move on a co-op command, so
  // the host's save is what persists it, and on a journal-native campaign
  // refreshSavedRecordAfterCommit adopts the rewritten row and clears it.
  // So does a baseline whose saved row is behind it (2.3.61): after a
  // full reload, the commands the row lacks are the host's to save.
  const install = (serverState: boolean, revision?: number): void => {
    const { dirty, baseVersion } = useCampaignPersistenceStore.getState();
    underEdit = dirty ? { baseVersion, serverState } : undefined;
    cell.waiting = undefined;
    cell.revision = revision;
    cell.copy = openCampaign()?.coopSession;
    cell.heard = undefined;
    const { state } = cell.current;
    cell.installed = state ?? undefined;
    cell.installedRow = cell.rowFollowsLog;
    if (state)
      cell.builtOn = {
        balance: state.balance,
        factionStanding: state.factionStanding,
      };
    cell.unsaved = !serverState;
    projectStateOntoCampaignStore(
      getCampaignStore(),
      campaignId,
      state,
      serverState,
    );
  };
  const installWaiting = (): void => {
    if (!cell.waiting || mustWait()) return;
    install(cell.waiting.serverState, cell.waiting.revision);
  };

  // The campaign has no unsaved change any more. Its save carried the events
  // the page shows, or a saved row replaced it. Only where the row follows the
  // log does such a row include every event; elsewhere the log puts back its own.
  const settleUnsaved = (): void => {
    if (!cell.unsaved) return;
    const campaign = openCampaign();
    const { lastPersistedCampaign } = useCampaignPersistenceStore.getState();
    // A load puts the row's own money on the page; a save leaves the page's.
    const replaced =
      campaign !== null &&
      campaign.finances === lastPersistedCampaign?.finances;
    if (replaced && cell.rowFollowsLog === false)
      cell.waiting = {
        serverState: false,
        revision: cell.waiting?.revision ?? foldRevision(cell),
      };
    else cell.unsaved = false;
  };

  // A save that failed for good puts back the row the page had, which can be
  // older than what was installed under the change it takes back.
  const restoreAfterRollback = (): void => {
    const under = underEdit;
    underEdit = undefined;
    const { baseVersion, lastPersistedCampaign } =
      useCampaignPersistenceStore.getState();
    const { finances } = openCampaign() ?? {};
    if (
      under?.baseVersion === baseVersion &&
      finances &&
      finances === lastPersistedCampaign?.finances
    )
      cell.waiting ??= {
        serverState: under.serverState,
        revision: foldRevision(cell),
      };
  };

  // After the step that settled the save, which can also replace the campaign.
  let disposed = false;
  const offSaves = useCampaignPersistenceStore.subscribe((state, before) => {
    if (!isLive()) {
      dispose();
      return;
    }
    // A row can also replace the campaign under roster changes that stay unsaved.
    const isUnderEdits =
      state.dirty &&
      state.baseVersion !== before.baseVersion &&
      state.lastPersistedCampaign !== null &&
      openCampaign()?.finances === state.lastPersistedCampaign.finances;
    if (isUnderEdits) fromRow = openCampaign() ?? undefined;
    if (
      before.dirty &&
      (!state.dirty || isUnderEdits) &&
      state.campaignId === campaignId
    ) {
      settleUnsaved();
      if (!state.dirty) restoreAfterRollback();
    }
    if (cell.waiting)
      queueMicrotask(() => {
        if (!disposed) installWaiting();
      });
  });

  const fold = (
    event: ICampaignEvent,
    kind: IServerMessage['kind'],
    before: ICampaignAuthoritativeFold,
  ): void => {
    const folded = foldCampaignFrame(before, event);
    const revision = foldedRevisionOf(event);
    if (folded === before) {
      // A newer baseline this page cannot read: what follows builds on it.
      if (
        event.type === 'CampaignSnapshotPublished' &&
        (revision ?? 0) > before.lastSequence
      )
        cell.behind = true;
      return;
    }
    cell.current = folded;
    if (event.type === 'CampaignSnapshotPublished') {
      cell.behind = false;
      // A checkpoint saves the row in the same transaction. A reconnect
      // snapshot has sequence -1 and reports the source's current status.
      cell.rowFollowsLog =
        event.sequence >= 0 ||
        (event.payload.rowFollowsLog ?? cell.rowFollowsLog);
    }
    const committed = kind === 'CampaignEvent';
    const campaign = openCampaign();
    const isOldNews =
      committed &&
      tellsHostNothingNew(event, before.state, folded.state, campaign);
    // A row that follows the log has the event when it is opened again.
    const isInRow = committed
      ? isOldNews || (!campaign && cell.rowFollowsLog === true)
      : !savedRowBehindBaseline(event);
    const asServerState = (cell.waiting?.serverState ?? true) && isInRow;
    // A campaign that names no revision can lack an order before this one.
    if (isOldNews && !cell.waiting)
      cell.revision = cell.revision === undefined ? undefined : revision;
    else if (mustWait()) {
      // The revision the campaign includes can now stand for another order, or
      // for none, and its money for orders that are gone. What it was built on
      // stays known: after a reload only that tells what the host paid.
      if (isHistoryReplaced()) {
        cell.revision = undefined;
        cell.lostBase = cell.builtOn;
      }
      cell.waiting = { serverState: asServerState, revision };
    } else install(asServerState, revision);
  };

  // A committed event, never the CampaignSnapshot-kind baseline a (re)connect
  // hydrates with: on a journal-native campaign the command behind it rewrote
  // the saved record at the next row version (U35e), which the host's next
  // whole-envelope save must carry or be refused 409 and rolled back. A failed
  // read stays owed, and the next heartbeat of the server repeats it: a receipt
  // that waited for it would hold back every later change.
  let owedSince: number | undefined;
  // The first read of the page's copy failed, so there is no row to refresh yet:
  // open it again, which decides about the changes in that copy. A page that is
  // still reading, or was told that there is no row, is left to that.
  const mustOpen = (): boolean => {
    const { campaignId: bound, saveState } =
      useCampaignPersistenceStore.getState();
    return (
      isUnread() &&
      bound === null &&
      saveState === 'error' &&
      openCampaign() !== null
    );
  };
  const readRecord = async (): Promise<void> => {
    owedSince = undefined;
    const read = await (
      mustOpen()
        ? useCampaignPersistenceStore.getState().loadCampaign(campaignId)
        : refreshSavedRecordAfterCommit({ campaignId })
    ).catch(() => false);
    const saves = useCampaignPersistenceStore.getState();
    // A campaign that is not open is read when it is opened.
    owedSince =
      !read && (saves.campaignId === campaignId || mustOpen())
        ? saves.editSeq
        : undefined;
  };
  const readOwed = (): void => {
    const { dirty, editSeq } = useCampaignPersistenceStore.getState();
    // The read would replace an edit made since: its own save goes first. One
    // of the roster alone outlasts the read.
    if (
      owedSince === undefined ||
      (dirty && editSeq !== owedSince && !hostChangedOnlyRoster(campaignId))
    )
      return;
    void readRecord();
  };

  /** Whether the held fold includes this frame. */
  const take = (message: IServerMessage, tagged: boolean): boolean => {
    const event = campaignEventFromMessage(message);
    if (event?.campaignId !== campaignId) return true;
    const isBaseline = event.type === 'CampaignSnapshotPublished';
    // The host is sent every event, so a missing number is a lost one.
    if (
      cell.current.lastSequence >= 0 &&
      !cell.behind &&
      event.sequence > cell.current.lastSequence + 1
    ) {
      cell.behind = true;
      mayAsk = true;
    }
    // Its facts are no use without the ones before it.
    if (cell.behind && !isBaseline) {
      // A server that awaits receipts closes the connection for one by itself.
      if (!tagged && mayAsk && askForBaseline) {
        mayAsk = false;
        askForBaseline();
      }
      return false;
    }
    const held = cell.current;
    // The baseline of a connection that awaits receipts is what the server
    // holds now, even where a restored history is shorter than the one here.
    const isOpening = tagged && isBaseline && event.sequence < 0;
    fold(
      event,
      message.kind,
      isOpening ? EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD : held,
    );
    // A restored history also restored what only the saved campaign carries.
    if (
      message.kind === 'CampaignEvent'
        ? cell.current !== held
        : isOpening && replacesCampaignHistory(held, cell.current)
    )
      void readRecord();
    return !cell.behind;
  };
  transport.installGuestViewApplier?.((view) => take(view, true));
  const offFrame = transport.onFrame((message) => {
    if (message.kind === 'Heartbeat') readOwed();
    else if (!('viewId' in message && message.viewId)) take(message, false);
  });

  const dispose = (): void => {
    disposed = true;
    offSaves();
    offFrame();
  };
  return {
    bindPage: (continued, onNeedsBaseline) => {
      pages += 1;
      askForBaseline = onNeedsBaseline;
      mayAsk = cell.behind;
      if (continued) {
        if (!useCampaignPersistenceStore.getState().dirty) settleUnsaved();
        cell.waiting ??= { serverState: true, revision: foldRevision(cell) };
        installWaiting();
      }
      return {
        behind: cell.behind,
        release: () => {
          pages -= 1;
          if (askForBaseline === onNeedsBaseline) askForBaseline = undefined;
          if (!isLive()) dispose();
        },
      };
    },
    dispose,
  };
}
