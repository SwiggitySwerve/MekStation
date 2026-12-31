/**
 * Module-scoped owner of the GM's authoritative folds (P2CG1G1, CF11/M2),
 * the host counterpart of the guest's campaign mirror store. It holds one
 * lineage for each campaign this browser hosts. A rebind continues it only on
 * the same live transport bound to the same campaign and match, so a remount
 * keeps the fold and launch facts later frames build on. Any other binding (an
 * unbound transport, a replacement after a rejoin) starts a fresh cell at
 * EMPTY, which a writer still holding the old cell cannot reach. A new
 * connection of the same match changes nothing in the campaign on the page, so
 * its cell keeps the revision that campaign includes. Cached view state only:
 * never readiness or durable proof.
 */

import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { ICoopSession } from '@/types/campaign/CoopSession';

import {
  getActiveCampaignSyncTransport,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';

import {
  EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD,
  type ICampaignAuthoritativeFold,
} from './campaignAuthoritativeFold';

/** The cell the GM's campaign mirror writes. */
export interface ICampaignHostFoldCell {
  current: ICampaignAuthoritativeFold;
  /**
   * The log revision the host's campaign includes (2.3.61), which its save
   * names: a snapshot's payload revision, else the folded event's sequence.
   * Behind `current.lastSequence` while the fold waits for an unsaved change
   * of the host to be saved, or for the campaign to be opened again.
   */
  revision?: number;
  /**
   * The session object of the campaign `installed` was put on. An edit keeps
   * that object; a copy read from the server or the browser has another.
   */
  copy?: ICoopSession;
  /**
   * What an earlier connection heard last, while `revision` is still the one
   * from there: nothing has been installed on this connection yet.
   */
  heard?: ICampaignAuthoritativeFold;
  /**
   * The fold lacks frames of the stream, so only a full baseline may move it:
   * an event builds on the ones before it.
   */
  behind: boolean;
  /** The shared state last put on the host's campaign. */
  installed?: ICampaignAuthoritativeState;
  /** The campaign shows events that no save of the host has carried yet. */
  unsaved?: boolean;
  /** The last baseline said whether each event also rewrites the saved row. */
  rowFollowsLog?: boolean;
  /** What `current` holds beyond the host's campaign, not installed there yet. */
  waiting?: { readonly serverState: boolean; readonly revision?: number };
}

export interface ICampaignHostFoldBinding {
  readonly campaignId: string;
  readonly matchId: string;
  readonly transport: ICampaignSyncTransport;
  /** The transport was in use already, so its baseline may be gone by. */
  readonly reused: boolean;
}

interface IHostFoldLineage extends ICampaignHostFoldBinding {
  readonly cell: ICampaignHostFoldCell;
}

/** By campaign id. A closed connection leaves its revision for later saves. */
const held = new Map<string, IHostFoldLineage>();

/**
 * The held host fold's revision, when this graph holds one for `campaignId`.
 * One from an earlier connection counts only for the copy it was installed on,
 * which `copy`, the session of the open campaign, tells.
 */
export function heldCampaignHostFoldRevision(
  campaignId: string,
  copy?: ICoopSession,
): number | undefined {
  const cell = held.get(campaignId)?.cell;
  return cell?.heard && cell.copy !== copy ? undefined : cell?.revision;
}

/** The shared state last put on the open campaign of this host. */
export function heldCampaignHostState(
  campaignId: string,
): ICampaignAuthoritativeState | undefined {
  return held.get(campaignId)?.cell.installed;
}

/**
 * The fold cell for one host binding: the held cell when the binding is to the
 * same campaign and match on the same registered transport, otherwise a fresh
 * cell at EMPTY that replaces it. On another connection of the same match that
 * one takes over which revision the host's campaign includes.
 */
export function claimCampaignHostFold(binding: ICampaignHostFoldBinding): {
  readonly cell: ICampaignHostFoldCell;
  readonly continued: boolean;
} {
  const { campaignId, matchId, transport, reused } = binding;
  const lineage = held.get(campaignId);
  if (
    lineage?.transport === transport &&
    lineage.matchId === matchId &&
    transport.campaignId === campaignId &&
    getActiveCampaignSyncTransport(matchId) === transport
  )
    return { cell: lineage.cell, continued: true };
  const before = lineage?.matchId === matchId ? lineage.cell : undefined;
  const cell: ICampaignHostFoldCell = {
    current: EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD,
    behind: reused,
    revision: before?.revision,
    copy: before?.copy,
    heard: before?.current.state ? before.current : before?.heard,
  };
  transport.resumeFrom?.(() => (cell.behind ? -1 : cell.current.lastSequence));
  held.set(campaignId, { ...binding, cell });
  return { cell, continued: false };
}
