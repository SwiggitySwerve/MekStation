/**
 * What the game master's page does with the campaign stream it publishes: it
 * folds every frame into the held cell and puts the result on the open
 * campaign. A fold that lacks frames takes nothing but a full baseline, and
 * what it holds waits while it would undo a change of the host not saved yet.
 * A saved row that replaces the campaign and lacks events of the log, as one
 * another tab saved can, gets them back.
 */

import type { ICampaignHostFoldCell } from '@/lib/campaign/coop/campaignHostFoldStore';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { foldCampaignFrame } from '@/lib/campaign/coop/campaignAuthoritativeFold';
import { projectStateOntoCampaignStore } from '@/stores/campaign/coopCampaignProjection';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import {
  foldedRevisionOf,
  refreshSavedRecordAfterCommit,
  savedRowBehindBaseline,
  tellsHostNothingNew,
} from './campaignCoopSurfaceHelpers';

export interface IHostCampaignMirror {
  /** Takes one campaign event off the stream, with the kind of its frame. */
  readonly consume: (
    event: ICampaignEvent,
    kind: IServerMessage['kind'],
  ) => void;
  readonly dispose: () => void;
}

/** Whether the campaign shows the money and standings of the shared state. */
function showsShared(
  { finances, factionStandings }: ICampaign,
  state: ICampaignAuthoritativeState,
): boolean {
  return (
    finances.balance.amount === state.balance &&
    Object.entries(state.factionStanding).every(
      ([id, regard]) => factionStandings[id]?.regard === regard,
    )
  );
}

export function bindHostCampaignMirror({
  campaignId,
  cell,
  continued,
  store,
  onNeedsBaseline,
}: {
  readonly campaignId: string;
  readonly cell: ICampaignHostFoldCell;
  /** The cell is one an earlier page folded: show what it holds. */
  readonly continued: boolean;
  readonly store: ReturnType<typeof useCampaignStore>;
  /** The live connection sent its baseline before this page listened. */
  readonly onNeedsBaseline: () => void;
}): IHostCampaignMirror {
  let mayAsk = cell.behind;

  // The host changed money or standings since the last install, and the change
  // is not saved: installing now would undo it. Anything else the host edits
  // stays, because an install does not write it.
  const wouldUndoUnsaved = (): boolean => {
    const { campaign } = store.getState();
    const { state } = cell.current;
    const saves = useCampaignPersistenceStore.getState();
    return (
      saves.dirty &&
      saves.campaignId === campaignId &&
      campaign?.id === campaignId &&
      state !== null &&
      !showsShared(campaign, state) &&
      !(cell.installed && showsShared(campaign, cell.installed))
    );
  };
  // `serverState`: a baseline or checkpoint, or the remount re-projection,
  // installs without marking dirty. A committed event's fold stays an
  // edit: a snapshot-authority row does not move on a co-op command, so
  // the host's save is what persists it, and on a journal-native campaign
  // refreshSavedRecordAfterCommit adopts the rewritten row and clears it.
  // So does a baseline whose saved row is behind it (2.3.61): after a
  // full reload, the commands the row lacks are the host's to save.
  const install = (serverState: boolean, revision?: number): void => {
    cell.waiting = undefined;
    cell.revision = revision;
    cell.installed = cell.current.state ?? undefined;
    cell.unsaved = !serverState;
    projectStateOntoCampaignStore(
      store,
      campaignId,
      cell.current.state,
      serverState,
    );
  };
  const installWaiting = (): void => {
    if (!cell.waiting || wouldUndoUnsaved()) return;
    install(cell.waiting.serverState, cell.waiting.revision);
  };

  // The campaign has no unsaved change any more. Its save carried the events
  // the page shows, or a saved row replaced it. Only where the row follows the
  // log does such a row include every event; elsewhere the log puts back its own.
  const settleUnsaved = (): void => {
    if (!cell.unsaved) return;
    const { campaign } = store.getState();
    const { lastPersistedCampaign } = useCampaignPersistenceStore.getState();
    // A load puts the row's own money on the page; a save leaves the page's.
    const replaced =
      campaign?.id === campaignId &&
      campaign.finances === lastPersistedCampaign?.finances;
    if (replaced && cell.rowFollowsLog === false)
      cell.waiting = {
        serverState: false,
        revision: cell.waiting?.revision ?? cell.revision,
      };
    else cell.unsaved = false;
  };

  if (continued) {
    if (!useCampaignPersistenceStore.getState().dirty) settleUnsaved();
    cell.waiting ??= { serverState: true, revision: cell.revision };
    installWaiting();
  }
  // After the step that settled the save, which can also replace the campaign.
  let disposed = false;
  const offSaves = useCampaignPersistenceStore.subscribe((state, before) => {
    if (before.dirty && !state.dirty && state.campaignId === campaignId)
      settleUnsaved();
    if (cell.waiting)
      queueMicrotask(() => {
        if (!disposed) installWaiting();
      });
  });

  const fold = (event: ICampaignEvent, kind: IServerMessage['kind']): void => {
    const before = cell.current;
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
      cell.rowFollowsLog = event.payload.rowFollowsLog ?? cell.rowFollowsLog;
    }
    const committed = kind === 'CampaignEvent';
    const isOldNews =
      committed &&
      tellsHostNothingNew(
        event,
        before.state,
        folded.state,
        store.getState().campaign,
      );
    const asServerState =
      (cell.waiting?.serverState ?? true) &&
      (isOldNews || (!committed && !savedRowBehindBaseline(event)));
    if (isOldNews && !cell.waiting) cell.revision = revision;
    else if (wouldUndoUnsaved())
      cell.waiting = { serverState: asServerState, revision };
    else install(asServerState, revision);
  };

  return {
    consume: (event, kind) => {
      // The host is sent every event, so a missing number is a lost one.
      if (
        !cell.behind &&
        cell.current.lastSequence >= 0 &&
        event.sequence > cell.current.lastSequence + 1
      ) {
        cell.behind = true;
        mayAsk = true;
      }
      if (cell.behind && event.type !== 'CampaignSnapshotPublished') {
        // Its facts are no use without the ones before it.
        if (mayAsk) {
          mayAsk = false;
          onNeedsBaseline();
        }
      } else {
        const before = cell.current;
        fold(event, kind);
        // A committed event, never the CampaignSnapshot-kind baseline a
        // (re)connect hydrates with: on a journal-native campaign the
        // command behind it rewrote the saved record at the next row
        // version (U35e), which the host's next whole-envelope save
        // must carry or be refused 409 and rolled back.
        if (kind === 'CampaignEvent' && cell.current !== before)
          refreshSavedRecordAfterCommit(event);
      }
    },
    dispose: () => {
      disposed = true;
      offSaves();
    },
  };
}
