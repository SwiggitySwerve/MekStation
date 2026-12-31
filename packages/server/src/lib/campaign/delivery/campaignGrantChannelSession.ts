/**
 * Per-socket grant delivery session.
 *
 * Backfill and live items both come from projectCampaignStreamForGrant
 * so scope filtering and sequence assignment share one path. Live
 * fan-out is a wakeup after durable append; the host event is never
 * forwarded. An out-of-scope wakeup sends nothing. Time is injected.
 */

import type {
  CampaignGrantNullCursorBackfill,
  ICampaignGrantDeliveryItem,
} from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { IScopedCampaignSnapshot } from '@/lib/campaign/delivery/campaignGrantSnapshotTypes';
import type { IVerifiedPrincipal } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import type {
  DeliveryCursorValidation,
  IDeliveryCursor,
  IDeliveryEpochBaseline,
} from '@/lib/multiplayer/server/delivery/IDeliveryEpochStore';
import type { IErrorCode, IServerMessage } from '@/types/multiplayer/Protocol';

import {
  grantChannelInternalFrame,
  grantDeliveryRefusedFrame,
  grantSnapshotMismatchFrame,
} from '@/lib/campaign/delivery/campaignGrantChannelAuth';
import { scopedSnapshotWireEvent } from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import { logger } from '@/utils/logger';

import type { IProjectCampaignStreamDeps } from './projectCampaignStreamForGrant';

import {
  buildScopedCampaignSnapshot,
  depsForGrant,
  serveScopedCampaignSnapshot,
} from './buildScopedCampaignSnapshot';
import { isCampaignGrantActive } from './CampaignGrantMembershipSource';
import {
  CampaignGrantProgress,
  type ICampaignGrantDeliveryControl,
} from './campaignGrantProgress';
import {
  epochRequest,
  loadGrant,
  projectCampaignStreamForGrant,
} from './projectCampaignStreamForGrant';

/**
 * Wakeup source for live delivery. The listener takes no event so a
 * caller cannot accidentally forward journal-bearing host events.
 */
export interface ICampaignGrantLiveSource {
  subscribe(listener: () => void): () => void;
}

export interface ICampaignGrantChannelSessionDeps {
  readonly socketSend: (message: IServerMessage) => void;
  readonly closeTyped: (code: IErrorCode, reason: string) => void;
  readonly matchId: string;
  readonly campaignId: string;
  readonly grantId: string;
  readonly principal: IVerifiedPrincipal;
  readonly projectDeps: IProjectCampaignStreamDeps;
  readonly liveSource: ICampaignGrantLiveSource;
  readonly cleanupFns: Set<() => void>;
  readonly nowIso: () => string;
  /** Present when the binder can persist acknowledgements from this socket. */
  readonly onSession?: (control: ICampaignGrantDeliveryControl) => void;
  readonly membershipRevoked?: () => boolean;
  /**
   * Null-cursor backfill policy. Required so snapshot-plus-tail cannot
   * silently replace the full-stream join proven by task 3.3.
   */
  readonly nullCursorBackfill: CampaignGrantNullCursorBackfill;
}

/**
 * Upper bound on projections per drain turn. A drain re-projects until
 * the stream is quiet; the bound keeps a pathological wake-per-commit
 * storm from monopolising the event loop, and the leftover signal is
 * carried into the next turn rather than dropped.
 */
const MAX_DRAIN_ITERATIONS = 8;

/**
 * How often a live session asks whether its grant still holds. A caught-up
 * session projects nothing, and neither an expiry nor a revocation wakes it.
 */
const GRANT_CHECK_MS = 15_000;

/**
 * Runs the replay/live handshake for one grant socket. The live
 * subscription is attached BEFORE the replay and its wakeups are
 * buffered, so a commit landing mid-replay cannot fall into the gap
 * between "already read" and "not yet subscribed"; a stale cursor
 * detaches again so it cannot generate live rebaseline spam.
 */
export async function startCampaignGrantChannelSession(
  deps: ICampaignGrantChannelSessionDeps,
  joinCursor: IDeliveryCursor | null,
): Promise<void> {
  const session = new CampaignGrantChannelSession(
    { ...deps, projectDeps: depsForGrant(deps.projectDeps, deps.grantId) },
    joinCursor,
  );
  await session.start();
}

class CampaignGrantChannelSession {
  private readonly progress: CampaignGrantProgress;
  private sentJoinDelivery = false;
  private active = true;
  /** A drain loop is running; further wakes join it rather than racing. */
  private draining = false;
  /** At least one wakeup is owed a projection. Collapses a storm to one. */
  private pendingWake = false;
  /** Wakeups are buffered until the replay has handed over to live. */
  private liveReleased = false;
  private detachLive: (() => void) | null = null;

  public constructor(
    private readonly deps: ICampaignGrantChannelSessionDeps,
    joinCursor: IDeliveryCursor | null,
  ) {
    this.progress = new CampaignGrantProgress(
      joinCursor,
      deps.onSession ? () => this.requestPump() : undefined,
    );
  }

  public async start(): Promise<void> {
    // Subscribed before the first read, so nothing committed during the
    // replay can be missed by BOTH the replay and the live path. Wakeups
    // that arrive now are held, not acted on.
    this.attachLiveSubscription();
    this.deps.onSession?.({
      acceptsAck: (cursor) => this.active && this.progress.acceptsAck(cursor),
      acknowledge: (cursor) => {
        if (!this.active) return;
        this.progress.acknowledge(cursor);
        if (this.liveReleased && this.pendingWake) void this.drainLive();
      },
      stop: () => this.releaseLiveSubscription(),
    });
    const first =
      this.progress.cursor === null &&
      this.deps.nullCursorBackfill === 'snapshot-plus-tail'
        ? await this.deliverSnapshotJoin()
        : await this.projectCurrentCursor();
    if (!this.active || first === 'closed' || first === 'stale') {
      // A stale cursor gets its rebaseline and nothing else: staying
      // subscribed would re-send that frame on every later commit.
      this.releaseLiveSubscription();
      return;
    }
    // One drain regardless of whether a wakeup arrived, so a join always
    // confirms it is caught up before the socket goes quiet.
    this.liveReleased = true;
    this.pendingWake = true;
    await this.drainLive();
  }

  /**
   * Registers a wakeup on the live source and starts the grant check. Both
   * end through the binder's cleanupFns set, so disconnect leaks neither.
   */
  private attachLiveSubscription(): void {
    const unsubscribe = this.deps.liveSource.subscribe(() => {
      this.requestPump();
    });
    const grantCheck = setInterval(() => this.checkGrant(), GRANT_CHECK_MS);
    grantCheck.unref?.();
    const stop = (): void => {
      if (!this.active) return;
      this.active = false;
      clearInterval(grantCheck);
      this.progress.stop();
      unsubscribe();
    };
    this.detachLive = stop;
    this.deps.cleanupFns.add(stop);
  }

  /** Drops the live subscription for a session that will not go live. */
  private releaseLiveSubscription(): void {
    const stop = this.detachLive;
    if (stop === null) return;
    this.detachLive = null;
    this.deps.cleanupFns.delete(stop);
    stop();
  }

  /**
   * Records that a projection is owed and starts a drain if one is not
   * already running. Collapsing to a flag is what makes a burst of
   * wakeups cost one projection instead of one each - and it is also
   * what keeps two projections from reading the same cursor and putting
   * the same sequence on the wire twice.
   */
  private requestPump(): void {
    if (!this.active) return;
    this.pendingWake = true;
    if (!this.liveReleased) return;
    void this.drainLive();
  }

  /**
   * Drains owed projections until the stream is quiet. Re-entrant calls
   * return immediately: the running loop picks up the flag they set.
   */
  private async drainLive(): Promise<void> {
    if (this.draining || this.progress.waiting) return;
    this.draining = true;
    try {
      let iterations = 0;
      while (
        this.active &&
        !this.progress.waiting &&
        this.pendingWake &&
        iterations < MAX_DRAIN_ITERATIONS
      ) {
        this.pendingWake = false;
        iterations += 1;
        const result = await this.projectCurrentCursor();
        if (result === 'stale' || result === 'closed') {
          this.releaseLiveSubscription();
          return;
        }
      }
    } catch (error) {
      this.failInternal(error);
    } finally {
      this.draining = false;
    }
    // Hit the bound with work still owed: continue on a later turn so a
    // storm yields the event loop instead of being silently truncated.
    if (this.active && !this.progress.waiting && this.pendingWake) {
      void Promise.resolve().then(() => this.drainLive());
    }
  }

  /**
   * Null-cursor join on the snapshot path: scoped snapshot as-of the
   * projected head, then the remaining tail (empty at a quiet head),
   * then the cursor sits at asOf so live items continue contiguously.
   */
  private async deliverSnapshotJoin(): Promise<'page' | 'stale' | 'closed'> {
    let built;
    try {
      built = await buildScopedCampaignSnapshot(this.deps.projectDeps, {
        principal: this.deps.principal,
        grantId: this.deps.grantId,
        nowIso: this.deps.nowIso(),
      });
    } catch (error) {
      this.failInternal(error);
      return 'closed';
    }

    if (!this.active) return 'closed';
    if (built.kind === 'refused' || !this.stillAuthorized())
      return this.refuse();
    if (built.kind === 'stale-epoch') {
      this.sendRebaseline(built.newBaseline);
      return 'stale';
    }
    if (built.kind === 'cut-rejected') {
      this.failInternal(new Error(built.reason));
      return 'closed';
    }

    const served = serveScopedCampaignSnapshot(
      built.snapshot,
      this.deps.grantId,
    );
    if (served.kind === 'refused') {
      const frame = grantSnapshotMismatchFrame();
      this.deps.closeTyped(frame.code, frame.reason);
      return 'closed';
    }

    const confirmed = await this.confirmPage(built.page.deliveryEpochId);
    if (confirmed !== 'page') return confirmed;
    this.progress.sent(built.page);
    this.sendSnapshot(served.snapshot);
    if (!this.active) return 'closed';
    this.sendDelivery(
      built.page.deliveryEpochId,
      built.page.baseline,
      built.tail,
    );
    this.sentJoinDelivery = true;
    return 'page';
  }

  /**
   * Sends the grant-keyed snapshot frame. asOfDeliverySequence is the
   * per-grant high water; the nested event has no source sequence.
   */
  private sendSnapshot(snapshot: IScopedCampaignSnapshot): void {
    this.deps.socketSend({
      kind: 'CampaignGrantSnapshot',
      matchId: this.deps.matchId,
      ts: this.deps.nowIso(),
      campaignId: this.deps.campaignId,
      grantId: this.deps.grantId,
      deliveryEpochId: snapshot.deliveryEpochId,
      baseline: {
        deliveryEpochId: snapshot.baseline.deliveryEpochId,
        effectiveGeneration: snapshot.baseline.effectiveGeneration,
      },
      asOfDeliverySequence: snapshot.asOfDeliverySequence,
      event: scopedSnapshotWireEvent(snapshot),
    });
  }

  /**
   * Single projection from the kept position (the rows after it only).
   * Join handshake always sends a delivery frame (possibly empty) so the
   * replica learns the baseline. Later empty pages send nothing.
   */
  private async projectCurrentCursor(): Promise<'page' | 'stale' | 'closed'> {
    let projected;
    try {
      projected = await projectCampaignStreamForGrant(this.deps.projectDeps, {
        principal: this.deps.principal,
        grantId: this.deps.grantId,
        cursor: this.progress.cursor,
        from: this.progress.position,
      });
    } catch (error) {
      this.failInternal(error);
      return 'closed';
    }

    if (!this.active) return 'closed';
    if (projected.kind === 'refused' || !this.stillAuthorized())
      return this.refuse();

    if (projected.kind === 'stale-epoch') {
      this.sendRebaseline(projected.newBaseline);
      return 'stale';
    }

    if (!this.sentJoinDelivery || projected.items.length > 0) {
      const confirmed = await this.confirmPage(projected.deliveryEpochId);
      if (confirmed !== 'page') return confirmed;
    }

    // An ACK may have arrived while the reads above were suspended.
    const applied = this.progress.cursor?.afterSequence ?? 0;
    const items =
      projected.items[0] && projected.items[0].deliverySequence <= applied
        ? projected.items.filter((item) => item.deliverySequence > applied)
        : projected.items;
    this.progress.sent(projected);
    if (!this.sentJoinDelivery || items.length > 0) {
      this.sendDelivery(projected.deliveryEpochId, projected.baseline, items);
      this.sentJoinDelivery = true;
    }
    return 'page';
  }

  /**
   * Asks again, once the journal read is over, whether its page may go out.
   * Another grant's issue, revocation or expiry replaces the epoch meanwhile;
   * the page is then dropped and only the new baseline is sent.
   */
  private async confirmPage(
    deliveryEpochId: string,
  ): Promise<'page' | 'stale' | 'closed'> {
    const { projectDeps, principal, campaignId } = this.deps;
    let epoch: DeliveryCursorValidation | null = null;
    try {
      const viewer = await projectDeps.viewerResolver.resolve(
        principal,
        campaignId,
      );
      epoch = projectDeps.deliveryStore.validateCursor(
        viewer,
        epochRequest(campaignId),
        { deliveryEpochId, afterSequence: 0 },
      );
    } catch (error) {
      // A lost membership rejects too: that is a refusal, not a fault.
      if (this.stillAuthorized()) {
        this.failInternal(error);
        return 'closed';
      }
    }
    if (!this.active) return 'closed';
    if (epoch === null || !this.stillAuthorized()) return this.refuse();
    if (epoch.kind === 'stale-epoch') {
      this.sendRebaseline(epoch.newBaseline);
      return 'stale';
    }
    return 'page';
  }

  /** Closes a socket whose grant ended while nothing was being sent to it. */
  private checkGrant(): void {
    try {
      if (!this.stillAuthorized()) this.refuse();
    } catch (error) {
      this.failInternal(error);
    }
  }

  /** Ends the session and closes its socket with the constant refusal. */
  private refuse(): 'closed' {
    this.releaseLiveSubscription();
    const frame = grantDeliveryRefusedFrame();
    this.deps.closeTyped(frame.code, frame.reason);
    return 'closed';
  }

  /** A revoked or expired grant must not escape through an already-started read. */
  private stillAuthorized(): boolean {
    const { projectDeps, campaignId, grantId, principal, membershipRevoked } =
      this.deps;
    const grant = loadGrant(projectDeps.grantStore, grantId);
    return (
      grant !== null &&
      grant.campaignId === campaignId &&
      grant.participantId === principal.principalId &&
      isCampaignGrantActive(grant, projectDeps.clock()) &&
      !membershipRevoked?.()
    );
  }

  /**
   * Sends a delivery frame. Items are already stripped of journal
   * fields by projectCampaignStreamForGrant.
   */
  private sendDelivery(
    deliveryEpochId: string,
    baseline: IDeliveryEpochBaseline,
    items: readonly ICampaignGrantDeliveryItem[],
  ): void {
    this.deps.socketSend({
      kind: 'CampaignGrantDelivery',
      matchId: this.deps.matchId,
      ts: this.deps.nowIso(),
      campaignId: this.deps.campaignId,
      grantId: this.deps.grantId,
      deliveryEpochId,
      baseline: {
        deliveryEpochId: baseline.deliveryEpochId,
        effectiveGeneration: baseline.effectiveGeneration,
      },
      items: items.map(function (item) {
        return {
          deliverySequence: item.deliverySequence,
          event: item.event,
        };
      }),
    });
  }

  /**
   * Sends the stale-epoch frame with a fresh baseline and no events.
   */
  private sendRebaseline(baseline: IDeliveryEpochBaseline): void {
    this.deps.socketSend({
      kind: 'CampaignGrantRebaseline',
      matchId: this.deps.matchId,
      ts: this.deps.nowIso(),
      campaignId: this.deps.campaignId,
      grantId: this.deps.grantId,
      baseline: {
        deliveryEpochId: baseline.deliveryEpochId,
        effectiveGeneration: baseline.effectiveGeneration,
      },
    });
  }

  /**
   * Closes as infrastructure. A store throw must not become AUTH_REJECTED.
   */
  private failInternal(error: unknown): void {
    if (!this.active) return;
    this.releaseLiveSubscription();
    logger.error(
      `[campaign-grant] channel closed campaignId=${this.deps.campaignId} grantId=${this.deps.grantId}`,
      error,
    );
    const frame = grantChannelInternalFrame();
    this.deps.closeTyped(frame.code, frame.reason);
  }
}
