/**
 * Campaign Mirror Store — the guest's read-only campaign mirror (CO1).
 *
 * The campaign-tier analogue of a P2P guest's battle mirror. In a
 * shared co-op campaign the guest does NOT own campaign state — the host
 * does (design D1). The guest runs a strict read-only mirror, advanced
 * solely by host-broadcast `ICampaignEvent`s through the single
 * `applyCampaignEvent` reducer.
 *
 * The store has no action that spends, hires or edits: a guest button
 * sends an `ICampaignIntent` to the host and waits for the resulting
 * broadcast event.
 */

import { create } from 'zustand';

import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';

import {
  foldCampaignEvent,
  foldCampaignSnapshot,
  type ICampaignAuthoritativeFold,
} from '@/lib/campaign/coop/campaignAuthoritativeFold';

// =============================================================================
// Mirror peer identity
// =============================================================================

/**
 * The peer identity that classifies a campaign as a mirror. Recorded on
 * the guest when it joins a shared campaign; absent for a solo campaign.
 */
export interface ICampaignMirrorPeers {
  /** The host peer's id (the campaign owner / authoritative writer). */
  readonly hostPeerId: string;
  /** The local guest peer's id. */
  readonly guestPeerId: string;
}

// =============================================================================
// Mirror store
// =============================================================================

interface CampaignMirrorState {
  /**
   * The mirrored campaign state, or `null` before the baseline
   * snapshot has arrived. A guest renders a "joining campaign…" state
   * in that window.
   */
  campaign: ICampaignAuthoritativeState | null;
  /** The host/guest peer identity, or `null` for a solo campaign. */
  peers: ICampaignMirrorPeers | null;
  /** The local peer id — the guest's own id when this is a mirror. */
  localPeerId: string | null;
  /** Highest event sequence applied — drives resync from the last seq. */
  lastSequence: number;
  /**
   * True when the host has disconnected: the mirror is frozen (it is
   * already read-only) and the guest UI shows a paused banner (design
   * D6 / spec scenario "Host disconnect pauses the session").
   */
  paused: boolean;
}

interface CampaignMirrorActions {
  /**
   * Enter mirror mode for a joined co-op campaign — record the peer
   * identity. Until `applySnapshot` runs, `campaign` stays `null`.
   */
  beginMirror: (peers: ICampaignMirrorPeers, localPeerId: string) => void;
  /**
   * Seed the mirror from a `CampaignSnapshotPublished` baseline. Used on
   * join and on a large-gap resync — the snapshot REPLACES whatever
   * state the mirror held.
   *
   * The framing baseline carries `sequence: -1`, so a join seeds the
   * mirror and the following log events (sequence 0+) all pass the
   * `applyEvent` ordering guard. For a large-gap resync the caller
   * passes `resumeSequence` — the live stream's next sequence minus one
   * — so `applyEvent` accepts the post-snapshot live events and rejects
   * stale tail events the snapshot already folded in.
   */
  applySnapshot: (
    snapshot: ICampaignEvent,
    resumeSequence?: number,
  ) => ICampaignAuthoritativeFold | null;
  /**
   * Advance the mirror by ONE host-broadcast campaign event through the
   * shared `applyCampaignEvent` reducer. This is the ONLY way a guest
   * mirror's `campaign` field ever changes. Out-of-order or duplicate
   * events (sequence <= `lastSequence`) are ignored — a replay burst
   * that arrived interleaved with live events still converges.
   */
  applyEvent: (event: ICampaignEvent) => ICampaignAuthoritativeFold | null;
  /** Mark the session paused — the host disconnected (design D6). */
  pause: () => void;
  /** Reset the mirror (leaving a campaign / test teardown). */
  reset: () => void;
}

export type CampaignMirrorStore = CampaignMirrorState & CampaignMirrorActions;

const INITIAL_STATE: CampaignMirrorState = {
  campaign: null,
  peers: null,
  localPeerId: null,
  lastSequence: -1,
  paused: false,
};

/**
 * The guest's campaign mirror store. A guest in a shared co-op campaign
 * binds this store; its `campaign` field is advanced SOLELY by
 * host-broadcast events through `applyEvent` — never by a local
 * mutation. There is intentionally no `updateCampaign` /
 * `spendFunds` / `hirePilot` action: a guest action is an intent to the
 * host, not a local write.
 */
export const useCampaignMirrorStore = create<CampaignMirrorStore>()((set) => ({
  ...INITIAL_STATE,

  beginMirror: (peers: ICampaignMirrorPeers, localPeerId: string): void => {
    set({
      peers,
      localPeerId,
      campaign: null,
      lastSequence: -1,
      paused: false,
    });
  },

  applySnapshot: (snapshot, resumeSequence) => {
    let accepted: ICampaignAuthoritativeFold | null = null;
    set((state) => {
      if (state.campaign && state.campaign.campaignId !== snapshot.campaignId)
        return {};
      // The adoption rules live in `campaignAuthoritativeFold` so the
      // GM/host surface folds its own stream through the SAME reducer
      // (design D9), not a second copy that can drift from this one.
      const next = foldCampaignSnapshot(
        { state: state.campaign, lastSequence: state.lastSequence },
        snapshot,
        resumeSequence,
      );
      if (!next) {
        return {};
      }
      accepted = next;
      return {
        campaign: next.state,
        lastSequence: next.lastSequence,
        paused: false,
      };
    });
    return accepted;
  },

  applyEvent: (event) => {
    let accepted: ICampaignAuthoritativeFold | null = null;
    set((state) => {
      if (state.campaign && state.campaign.campaignId !== event.campaignId)
        return {};
      // Out-of-order / duplicate guard — a replayed event the guest
      // also saw live during a reconnect race is dropped. Same shared
      // fold as `applySnapshot`.
      const next = foldCampaignEvent(
        { state: state.campaign, lastSequence: state.lastSequence },
        event,
      );
      if (!next) {
        return {};
      }
      accepted = next;
      return {
        campaign: next.state,
        lastSequence: next.lastSequence,
      };
    });
    return accepted;
  },

  pause: (): void => {
    set({ paused: true });
  },

  reset: (): void => {
    set({ ...INITIAL_STATE });
  },
}));
