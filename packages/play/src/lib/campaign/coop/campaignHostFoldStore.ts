/**
 * Module-scoped owner of the GM's authoritative fold (P2CG1G1, CF11/M2),
 * the host counterpart of the guest's campaign mirror store. It holds one
 * lineage per browser graph. A rebind continues it only on the same live
 * transport bound to the same campaign and match, so a remount keeps the
 * fold and launch facts later frames build on. Any other binding (an
 * unbound transport, a replacement after a rejoin, another campaign)
 * starts a fresh cell at EMPTY, which a writer still holding the old cell
 * cannot reach. Cached view state only: never readiness or durable proof.
 */

import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';

import {
  campaignEventFromMessage,
  getActiveCampaignSyncTransport,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';

import {
  EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD,
  type ICampaignAuthoritativeFold,
} from './campaignAuthoritativeFold';

/** The cell the GM surface's fold writes. */
export interface ICampaignHostFoldCell {
  current: ICampaignAuthoritativeFold;
  /**
   * The log revision the host's campaign includes (2.3.61), which its save
   * names: a snapshot's payload revision, else the folded event's sequence.
   * Behind `current.lastSequence` while the fold waits for an unsaved change
   * of the host to be saved.
   */
  revision?: number;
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
  /** A page folds the frames of the transport into the cell. */
  bound: boolean;
  readonly stopListening: () => void;
}

let held: IHostFoldLineage | null = null;

/**
 * Bound to the same campaign and match, still registered, and current
 * (CF-H3): no frame arrived while no page folded them.
 */
function continues(
  lineage: IHostFoldLineage | null,
  { campaignId, matchId, transport }: ICampaignHostFoldBinding,
): lineage is IHostFoldLineage {
  return (
    lineage !== null &&
    lineage.transport === transport &&
    lineage.campaignId === campaignId &&
    lineage.matchId === matchId &&
    transport.campaignId === campaignId &&
    getActiveCampaignSyncTransport(matchId) === transport &&
    !lineage.cell.behind
  );
}

/** The held host fold's revision, when this graph holds one for `campaignId`. */
export function heldCampaignHostFoldRevision(
  campaignId: string,
): number | undefined {
  return held?.campaignId === campaignId ? held.cell.revision : undefined;
}

/**
 * The fold cell for one host binding: the held cell when the binding
 * continues its lineage, otherwise a fresh cell at EMPTY that replaces it.
 * The page calls `release` when it stops folding.
 */
export function claimCampaignHostFold(binding: ICampaignHostFoldBinding): {
  readonly cell: ICampaignHostFoldCell;
  readonly continued: boolean;
  readonly release: () => void;
} {
  const continued = continues(held, binding);
  const lineage = continued && held ? held : startLineage(binding);
  lineage.bound = true;
  return {
    cell: lineage.cell,
    continued,
    release: () => {
      lineage.bound = false;
    },
  };
}

function startLineage(binding: ICampaignHostFoldBinding): IHostFoldLineage {
  held?.stopListening();
  const lineage: IHostFoldLineage = {
    ...binding,
    cell: {
      current: EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD,
      behind: binding.reused,
    },
    bound: true,
    stopListening: binding.transport.onFrame((message) => {
      if (!lineage.bound && campaignEventFromMessage(message))
        lineage.cell.behind = true;
    }),
  };
  binding.transport.resumeFrom?.(() =>
    lineage.cell.behind ? -1 : lineage.cell.current.lastSequence,
  );
  held = lineage;
  return lineage;
}
