/**
 * The consuming device's own sync client (design D6, needed by task 4.5).
 *
 * D6 says the replica DEVICE's server process stores the scoped stream
 * it receives; this is the part that dials the source and fetches it.
 *
 * Deliberate properties:
 *
 * - It RESUMES. The cursor comes from the replica store, so a restart
 *   continues where it left off instead of re-backfilling from zero,
 *   and the source can enforce exactly-once against it.
 * - It writes only its OWN replica stream. Cursor acknowledgements go
 *   upstream; source campaign events stay untouched.
 * - Ingest failure is FATAL to the connection, not silently skipped. A
 *   gap or collision means the local copy no longer matches the source,
 *   and continuing to append onto a diverged stream would bury that.
 * - Connected means the source ANSWERED. A join is repeated until it is,
 *   a bounded number of times, and heartbeats are echoed only after it: an
 *   echo is what keeps the source from reaping a socket it serves nothing.
 * - A replaced delivery epoch is not bridged. The stored stream keeps one
 *   epoch, so a replica that holds items ends; an empty one joins anew.
 * - The socket factory is injected, so the client is testable without a
 *   real server and usable with any ws implementation.
 */

import type { ICampaignGrantDeliveryItem } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { SQLiteCampaignReplicaStore } from '@/lib/campaign/replica/SQLiteCampaignReplicaStore';

import {
  HEARTBEAT_TIMEOUT_MS,
  ServerMessageSchema,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';

/** Minimal socket surface, so any ws implementation can drive this. */
export interface IReplicaSyncSocket {
  send(data: string): void;
  close(): void;
  on(event: 'message', listener: (data: unknown) => void): void;
  on(event: 'open' | 'close' | 'error', listener: () => void): void;
}

export type ReplicaSyncStatus = 'connecting' | 'connected' | 'disconnected';

type ReplicaConnectionState =
  | { readonly status: 'disconnected' }
  | {
      readonly status: 'connecting';
      readonly socket: IReplicaSyncSocket;
      readonly generation: number;
    }
  | {
      readonly status: 'connected';
      readonly socket: IReplicaSyncSocket;
      readonly generation: number;
    };

export interface ICampaignReplicaSyncOptions {
  readonly url: string;
  readonly matchId: string;
  readonly campaignId: string;
  readonly grantId: string;
  readonly playerId: string;
  /**
   * The signed grant token, forwarded VERBATIM. Typed as unknown on
   * purpose: a replica has no business interpreting a token, only
   * presenting it, and depending on the grant-store module here would
   * put the consuming device one import away from the issuing surface.
   */
  readonly token: unknown;
  readonly store: SQLiteCampaignReplicaStore;
  readonly socketFactory: (url: string) => IReplicaSyncSocket;
  readonly nowIso: () => string;
  /** Called when the connection ends, with the reason if it failed. */
  readonly onClosed?: (reason: string | null) => void;
}

/**
 * Waits after each join of one connection; after the last it gives up. The
 * source sends a lost first page again after one second, so the first wait is
 * longer: joining at the same moment would only fetch that page twice.
 */
const JOIN_RETRY_MS = [2000, 4000, 8000, 16_000, 30_000] as const;

/** Validate the full delivery identity before touching this grant's local stream. */
function replicaFrame(
  data: unknown,
  options: ICampaignReplicaSyncOptions,
): Extract<
  IServerMessage,
  { kind: 'CampaignGrantDelivery' | 'CampaignGrantRebaseline' | 'Heartbeat' }
> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(data));
  } catch {
    return null;
  }
  const result = ServerMessageSchema.safeParse(parsed);
  if (!result.success || result.data.matchId !== options.matchId) return null;
  const frame = result.data;
  if (frame.kind === 'Heartbeat') return frame;
  if (
    (frame.kind !== 'CampaignGrantDelivery' &&
      frame.kind !== 'CampaignGrantRebaseline') ||
    frame.campaignId !== options.campaignId ||
    frame.grantId !== options.grantId
  )
    return null;
  return frame;
}

export class CampaignReplicaSyncClient {
  private connection: ReplicaConnectionState = { status: 'disconnected' };
  private generationCounter = 0;
  /** Set while the source has not answered this connection's join. */
  private unansweredJoin: ReturnType<typeof setTimeout> | null = null;
  /** Runs while dialling and while subscribed; an unanswered join has its own schedule. */
  private sourceTimeout: ReturnType<typeof setTimeout> | null = null;

  public constructor(private readonly options: ICampaignReplicaSyncOptions) {}

  /** Current posture, so a UI can say offline rather than guess. */
  public status(): ReplicaSyncStatus {
    if (this.connection.status === 'connected' && this.unansweredJoin !== null)
      return 'connecting';
    return this.connection.status;
  }

  /**
   * Closes the connection unless the source is heard from in time: a dial may
   * never open, and an interrupted network may never deliver a close frame.
   */
  private awaitSource(): void {
    this.stopAwaitingSource();
    this.sourceTimeout = setTimeout(() => {
      this.closeActiveConnection({ notify: true, reason: 'source-silent' });
    }, HEARTBEAT_TIMEOUT_MS);
    this.sourceTimeout.unref?.();
  }

  private stopAwaitingSource(): void {
    if (this.sourceTimeout !== null) clearTimeout(this.sourceTimeout);
    this.sourceTimeout = null;
  }

  private isCurrentSocket(
    socket: IReplicaSyncSocket,
    generation: number,
  ): boolean {
    return (
      this.connection.status !== 'disconnected' &&
      this.connection.socket === socket &&
      this.connection.generation === generation
    );
  }

  private closeActiveConnection(
    notifyReason:
      | { readonly notify: true; readonly reason: string | null }
      | { readonly notify: false },
  ): void {
    const previous = this.connection;
    if (previous.status === 'disconnected') return;
    this.connection = { status: 'disconnected' };
    this.joinAnswered();
    this.stopAwaitingSource();
    try {
      previous.socket.close();
    } catch {
      // Socket already closed.
    }
    if (notifyReason.notify) {
      this.options.onClosed?.(notifyReason.reason);
    }
  }

  /**
   * Dials the source and joins with this device's grant, resuming from
   * the cursor the replica store already holds.
   */
  public async connect(): Promise<void> {
    const { options } = this;
    // Close any previous socket before opening a replacement so neither
    // the socket nor its listeners can leak or clobber the new connection.
    this.closeActiveConnection({ notify: false });

    const generation = (this.generationCounter += 1);
    const socket = options.socketFactory(options.url);
    this.connection = { status: 'connecting', socket, generation };
    this.awaitSource();

    socket.on('open', () => {
      if (
        !this.isCurrentSocket(socket, generation) ||
        this.connection.status !== 'connecting'
      ) {
        return;
      }
      this.connection = { status: 'connected', socket, generation };
      void this.join(socket, generation, 0);
    });

    // Process retries and heartbeats in wire order. A duplicate arriving during
    // a slow append must observe its committed prefix before planning its ingest.
    let pending = Promise.resolve();
    socket.on('message', (data) => {
      if (!this.isCurrentSocket(socket, generation)) return;
      pending = pending
        .then(async () => {
          if (!this.isCurrentSocket(socket, generation)) return;
          await this.handleFrame(data, socket, generation);
        })
        .catch(() => {
          if (this.isCurrentSocket(socket, generation)) {
            this.closeActiveConnection({
              notify: true,
              reason: 'replica-ingest-failed',
            });
          }
        });
    });

    socket.on('close', () => {
      if (!this.isCurrentSocket(socket, generation)) return;
      this.closeActiveConnection({ notify: true, reason: null });
    });

    socket.on('error', () => {
      if (!this.isCurrentSocket(socket, generation)) return;
      this.closeActiveConnection({ notify: true, reason: 'socket-error' });
    });
  }

  /**
   * Sends one join and schedules the next, which only an answer cancels. The
   * source reads no frame that arrives before it has bound the socket.
   */
  private async join(
    socket: IReplicaSyncSocket,
    generation: number,
    attempt: number,
  ): Promise<void> {
    const { options } = this;
    const wait = JOIN_RETRY_MS[attempt];
    if (wait === undefined) {
      this.closeActiveConnection({
        notify: true,
        reason: 'grant-join-unanswered',
      });
      return;
    }
    const owed = this.joinAfter(wait, socket, generation, attempt + 1);
    let cursor: Awaited<ReturnType<typeof options.store.lastCursor>>;
    try {
      cursor = await options.store.lastCursor(
        options.campaignId,
        options.grantId,
      );
    } catch {
      if (this.isCurrentSocket(socket, generation)) {
        this.closeActiveConnection({
          notify: true,
          reason: 'replica-read-failed',
        });
      }
      return;
    }
    // Answered, replaced or disconnected while the cursor was being read.
    if (this.unansweredJoin !== owed) return;
    try {
      socket.send(
        JSON.stringify({
          kind: 'CampaignGrantJoin',
          matchId: options.matchId,
          ts: options.nowIso(),
          playerId: options.playerId,
          campaignId: options.campaignId,
          grantId: options.grantId,
          token: options.token,
          // Resume: a restart continues where it left off, which is also
          // what lets the source enforce exactly-once against us.
          cursor,
        }),
      );
    } catch {
      // The scheduled join makes up for it.
    }
  }

  /**
   * Marks the join unanswered and sends it again after `ms`. The join schedule
   * replaces the silence deadline until a delivery answers.
   */
  private joinAfter(
    ms: number,
    socket: IReplicaSyncSocket,
    generation: number,
    attempt: number,
  ): ReturnType<typeof setTimeout> {
    const timer = setTimeout(
      () => void this.join(socket, generation, attempt),
      ms,
    );
    timer.unref?.();
    this.stopAwaitingSource();
    this.unansweredJoin = timer;
    return timer;
  }

  /** Cancels the scheduled join. */
  private joinAnswered(): void {
    if (this.unansweredJoin !== null) clearTimeout(this.unansweredJoin);
    this.unansweredJoin = null;
  }

  /** Stops consuming. The source is unaffected either way. */
  public disconnect(): void {
    this.closeActiveConnection({ notify: false });
  }

  /**
   * Ingests one delivery into the local replica stream. A refusal ends
   * the connection: a gap or collision means the local copy no longer
   * matches the source, and appending onto a diverged stream would hide
   * that rather than surface it.
   */
  private async handleFrame(
    data: unknown,
    socket: IReplicaSyncSocket,
    generation: number,
  ): Promise<void> {
    const delivery = replicaFrame(data, this.options);
    if (delivery === null) return;
    if (delivery.kind === 'Heartbeat') {
      if (this.unansweredJoin !== null) return;
      this.awaitSource();
      // Echo the server's timestamp only after all earlier work has settled.
      try {
        socket.send(JSON.stringify(delivery));
      } catch {
        // The socket's close/error handlers own connection loss.
      }
      return;
    }
    if (delivery.kind === 'CampaignGrantRebaseline') {
      const held = await this.options.store.lastCursor(
        this.options.campaignId,
        this.options.grantId,
      );
      if (!this.isCurrentSocket(socket, generation)) return;
      if (held !== null) {
        this.closeActiveConnection({
          notify: true,
          reason: 'delivery-foreign-epoch',
        });
      } else if (this.unansweredJoin === null) {
        // Waits first, so a source that rebaselines every join is not flooded.
        this.joinAfter(JOIN_RETRY_MS[0], socket, generation, 0);
      }
      return;
    }
    this.joinAnswered();
    this.awaitSource();
    if (delivery.items.length === 0) return;

    const result = await this.options.store.ingest(
      this.options.campaignId,
      this.options.grantId,
      {
        deliveryEpochId: delivery.deliveryEpochId,
        // The schema above is the runtime guarantee. The remaining gap
        // is a TYPE-modelling one: the wire schema describes an event
        // loosely, while the store's item type is a distributive Omit
        // over the event union, and a JSON round-trip cannot carry that
        // discriminant through. One narrow cast at the validated
        // boundary, rather than loosening the store's type for everyone.
        items: delivery.items as readonly ICampaignGrantDeliveryItem[],
      },
    );
    if (!this.isCurrentSocket(socket, generation)) return;
    if (result.kind !== 'applied' && result.kind !== 'duplicate') {
      this.closeActiveConnection({ notify: true, reason: result.reason });
      return;
    }
    const last = delivery.items[delivery.items.length - 1];
    if (last !== undefined) {
      this.acknowledge(delivery.deliveryEpochId, last.deliverySequence);
    }
  }

  /**
   * Reports the applied high-water mark to the source. Sent only AFTER a
   * successful ingest - the source reads it as "this is on that device".
   *
   * Fire-and-forget by design: a failed send is made up by the next
   * acknowledgement, and the sync connection does not depend on it.
   */
  private acknowledge(deliveryEpochId: string, ackedSequence: number): void {
    if (this.connection.status === 'disconnected') return;
    const { socket } = this.connection;
    try {
      socket.send(
        JSON.stringify({
          kind: 'CampaignGrantAck',
          matchId: this.options.matchId,
          ts: this.options.nowIso(),
          playerId: this.options.playerId,
          campaignId: this.options.campaignId,
          grantId: this.options.grantId,
          deliveryEpochId,
          ackedSequence,
        }),
      );
    } catch {
      // See above: never fatal to the sync connection.
    }
  }
}
