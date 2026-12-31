/** Delivery of the already-scoped room stream, one view at a time per socket. */
import type {
  CampaignGuestView,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import { RESYNC_SNAPSHOT_GAP } from '@/lib/multiplayer/server/CampaignSyncSession';
import { campaignScopeAdmits } from '@/lib/multiplayer/server/campaignWireScopeBoundary';
import { isCampaignWireEvent } from '@/types/campaign/CampaignSync';
import { logger } from '@/utils/logger';
import { generateUUID } from '@/utils/uuid';

import type { IMatchSocket } from './ServerMatchSocketTypes';

import { send } from './campaignSocketFrames';

const INITIAL_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;

const views = new WeakMap<IMatchSocket, CampaignGuestViews>();

export function usesGuestViews(socket: IMatchSocket): boolean {
  return views.has(socket);
}

/** Only the socket we sent this view to can release the next one. */
export function guestViewApplied(
  socket: IMatchSocket,
  viewId: string,
): number | undefined {
  return views.get(socket)?.applied(viewId);
}

/**
 * The session's viewer gate has already withheld private events and unsafe
 * snapshots. Never infer a lost frame from a gap in journal sequences.
 * Keep the next visible event behind this one until this socket confirms it.
 */
export class CampaignGuestViews {
  private readonly waiting: CampaignGuestView[] = [];
  private current: (CampaignGuestView & { viewId: string }) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  private proved = false;
  private delay = INITIAL_RETRY_MS;
  public grantActive?: () => boolean;

  constructor(
    private readonly socket: IMatchSocket,
    private readonly participantId: string,
    private readonly admitted: () => boolean,
    private appliedThrough = -1,
    private readonly isGm = false,
  ) {
    views.get(socket)?.stop();
    views.set(socket, this);
  }

  /** A join can produce a baseline before it finishes attaching the seat. */
  start(): void {
    this.started = true;
    this.next();
  }

  stop = (): void => {
    if (views.get(this.socket) === this) views.delete(this.socket);
    clearTimeout(this.timer);
    this.proved = false;
    this.current = null;
    this.waiting.length = 0;
  };

  offer(message: IServerMessage): void {
    if (views.get(this.socket) !== this) return;
    if (
      message.kind !== 'CampaignForcesChanged' &&
      message.kind !== 'CampaignSnapshot' &&
      message.kind !== 'CampaignEvent'
    ) {
      // A join refusal precedes admission. Later notices need the same
      // grant check as the scoped views.
      if (!this.started || this.canSend()) send(this.socket, message);
      return;
    }
    // A change during a read needs another read. All later wakes can share it.
    if (
      message.kind === 'CampaignForcesChanged' &&
      this.waiting.some((m) => m.kind === message.kind)
    )
      return;
    // Beyond the normal tail window a fresh, scoped join is cheaper and
    // bounds memory even for a connected guest that stops applying frames.
    // Closing the game master's connection pauses the session, so one long
    // command must not do it: only the last unanswered retry does.
    if (
      this.started &&
      !this.isGm &&
      this.waiting.length >= RESYNC_SNAPSHOT_GAP
    ) {
      this.resume();
      return;
    }
    this.waiting.push(message);
    this.next();
  }

  /** An empty queue before the first receipt is still an unproven window. */
  pending = (): number | undefined =>
    this.proved && !this.current
      ? undefined
      : this.proved
        ? this.appliedThrough
        : -1;

  applied(viewId: string): number | undefined {
    if (this.current?.viewId !== viewId) return;
    if (!this.canSend()) return;
    const event = 'event' in this.current ? this.current.event : undefined;
    const sequence = isCampaignWireEvent(event)
      ? event.type === 'CampaignSnapshotPublished' && event.sequence < 0
        ? (event.payload.revision ?? 0)
        : event.sequence
      : -1;
    this.proved = true;
    this.appliedThrough =
      event?.sequence === -1
        ? sequence
        : Math.max(this.appliedThrough, sequence);
    clearTimeout(this.timer);
    this.current = null;
    this.delay = INITIAL_RETRY_MS;
    this.next();
    return this.appliedThrough;
  }

  private resume(): void {
    this.stop();
    this.socket.close(1013, 'campaign-resume-needed');
  }

  private next(): void {
    if (!this.started || this.current) return;
    const message = this.waiting.shift();
    if (!message) return;
    this.current = { ...message, viewId: generateUUID() };
    this.deliver();
  }

  private canSend(): boolean {
    try {
      if (
        this.socket.readyState === 1 &&
        this.admitted() &&
        this.grantActive?.() !== false
      )
        return true;
    } catch (error) {
      logger.warn('Campaign guest membership could not be checked', error);
      this.socket.close(1011, 'membership-unavailable');
    }
    this.stop();
    return false;
  }

  private deliver(): void {
    const frame = this.current;
    if (!frame) return;
    if (
      !this.canSend() ||
      ('event' in frame &&
        !campaignScopeAdmits(frame.event.scope, {
          participantId: this.participantId,
          isGm: this.isGm,
        }))
    ) {
      this.stop();
      return;
    }
    this.timer = setTimeout(() => {
      // One last wait at the cap gives a slow read time to finish. A
      // silent application then rejoins from its last installed view.
      if (this.delay === MAX_RETRY_MS) {
        this.resume();
        return;
      }
      this.delay = Math.min(this.delay * 2, MAX_RETRY_MS);
      this.deliver();
    }, this.delay);
    this.timer.unref?.();
    send(this.socket, frame);
  }
}
