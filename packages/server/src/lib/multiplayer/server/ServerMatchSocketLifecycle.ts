/**
 * ServerMatchSocketLifecycle — owns the per-socket heartbeat timer and
 * the attached-socket registry for one `ServerMatchHost`.
 *
 * Design notes:
 *   - Owns nothing about the engine, store, or session — strictly socket
 *     plumbing. Callbacks decouple it from the host's pause / forfeit
 *     state machines.
 *   - Send failures from heartbeat pings are swallowed: the next idle
 *     check will reap the dead socket. The broadcaster has the same
 *     contract for fan-out.
 */

import type { IMatchSocket } from '@/lib/multiplayer/server/ServerMatchSocketTypes';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  nowIso,
} from '@/types/multiplayer/Protocol';

import type { ServerMatchBroadcaster } from './ServerMatchBroadcaster';

/**
 * Per-socket bookkeeping kept in a side-Map. We don't subclass the
 * socket itself because the `ws` library's WebSocket type is not
 * trivially extendable across versions.
 */
interface ISocketState {
  playerId: string;
  lastInboundAt: number;
  /**
   * Wall-clock ms when this socket attached. Host
   * migration promotes
   * the *longest-connected* surviving human seat — `connectedAt` is the
   * tiebreak so the most stable connection inherits host privilege.
   */
  connectedAt: number;
  /** Its first join was served: see `claimArrival`. */
  arrived?: true;
  heartbeatTimer: NodeJS.Timeout;
}

/**
 * Construction-time dependencies. The host owns the broadcaster + match
 * id + the "what to do when the last socket drops for a player"
 * callback; the lifecycle just borrows them.
 */
export interface IServerMatchSocketLifecycleDeps {
  readonly matchId: string;
  readonly broadcaster: ServerMatchBroadcaster;
  /**
   * Fired when a `detach` reduces the open-socket count for a
   * particular `playerId` to zero. The host uses this hook to start
   * the reconnect grace timer (see
   * `ServerMatchHost.maybeMarkPlayerPending`). Re-entrant safe — the
   * lifecycle has already removed the socket before invoking.
   */
  readonly onLastSocketDropped: (playerId: string) => void;
  /** What each heartbeat tells this connection it should hold, in a battle. */
  readonly owed?: (socket: IMatchSocket, playerId: string) => IOwedStream;
}

/** The part of a server's heartbeat that names the stream of a connection. */
export type IOwedStream = Pick<
  Extract<IServerMessage, { kind: 'Heartbeat' }>,
  'deliverySequence' | 'streamGeneration'
>;

export class ServerMatchSocketLifecycle {
  /**
   * Live registry of attached sockets keyed by socket identity. The
   * broadcaster keeps its own parallel set (registered via `attach` /
   * `detach`) — we don't read the broadcaster's set, we just keep the
   * two in lockstep.
   */
  private readonly sockets = new Map<IMatchSocket, ISocketState>();

  /** When the last socket left, or when this began. */
  private emptySince = Date.now();

  constructor(private readonly deps: IServerMatchSocketLifecycleDeps) {}

  /**
   * Snapshot of attached sockets and their player ids: the host revalidates every attached viewer after a lobby
   * mutation and detaches revoked members.
   */
  attachedSockets = (): readonly {
    readonly socket: IMatchSocket;
    readonly playerId: string;
  }[] =>
    Array.from(this.sockets.entries(), ([socket, state]) => ({
      socket,
      playerId: state.playerId,
    }));

  /**
   * Register a socket with the broadcaster and start its heartbeat
   * timer. Idempotent for the broadcaster (`Set.add`); for the
   * lifecycle, calling `attach` twice on the same socket overwrites
   * the prior heartbeat entry — callers shouldn't do that, but we
   * defensively `clearInterval` the old timer so we don't leak.
   */
  attach = (socket: IMatchSocket, playerId: string): void => {
    const existing = this.sockets.get(socket);
    const previousPlayerId =
      existing && existing.playerId !== playerId ? existing.playerId : null;
    if (existing) {
      clearInterval(existing.heartbeatTimer);
    }

    this.deps.broadcaster.register(socket);

    const heartbeatTimer = setInterval(() => {
      const state = this.sockets.get(socket);
      if (!state) return;
      // A connection that fell behind may stand still as long as a silent
      // one. While its queue shrinks it stays: the client applies a replay
      // only when it is complete, so closing it would start a long one on
      // a slow link again and again.
      const stuckSince = this.deps.broadcaster.stuckSince(socket);
      if (
        stuckSince !== undefined &&
        Date.now() - stuckSince > HEARTBEAT_TIMEOUT_MS
      ) {
        this.detach(socket);
        return;
      }
      const idleFor = Date.now() - state.lastInboundAt;
      if (idleFor > HEARTBEAT_TIMEOUT_MS) {
        // Treat as dead — close + detach. The detach path also
        // unregisters with the broadcaster so subsequent fan-outs
        // skip this socket.
        this.detach(socket);
        return;
      }
      try {
        const ts = nowIso();
        socket.send(
          JSON.stringify({
            kind: 'Heartbeat',
            matchId: this.deps.matchId,
            ts,
            ...this.deps.owed?.(socket, state.playerId),
          }),
          { compress: false },
        );
        this.deps.broadcaster.noteHeartbeatSent(socket, ts);
      } catch {
        // Socket is dead — the next idle check will reap it.
      }
    }, HEARTBEAT_INTERVAL_MS);

    // `unref` so a dangling timer doesn't keep Node alive in tests; a
    // substitute timer may lack it.
    if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();

    const nowMs = Date.now();
    this.sockets.set(socket, {
      playerId,
      lastInboundAt: nowMs,
      connectedAt:
        existing && existing.playerId === playerId
          ? existing.connectedAt
          : nowMs,
      heartbeatTimer,
    });

    if (previousPlayerId !== null && !this.hasPlayer(previousPlayerId)) {
      this.deps.onLastSocketDropped(previousPlayerId);
    }
  };

  /**
   * Whether this connection has just come: true for its first join. A page
   * that lacks something joins again on the same connection.
   */
  claimArrival = (socket: IMatchSocket): boolean => {
    const state = this.sockets.get(socket);
    if (!state || state.arrived) return false;
    state.arrived = true;
    return true;
  };

  /**
   * Tear down per-socket bookkeeping. Safe to call from any disconnect
   * path (client bye, heartbeat timeout, host shutdown). Idempotent.
   *
   * The socket is removed before `onLastSocketDropped` runs, so the callback
   * may re-enter. `close()` may throw if the peer already closed.
   */
  detach = (socket: IMatchSocket): void => {
    const state = this.sockets.get(socket);
    if (!state) return;
    clearInterval(state.heartbeatTimer);
    this.sockets.delete(socket);
    this.emptySince = Date.now();
    this.deps.broadcaster.unregister(socket);

    const { playerId } = state;
    if (!this.hasPlayer(playerId)) {
      this.deps.onLastSocketDropped(playerId);
    }

    try {
      socket.close();
    } catch {
      // already closed — ignore
    }
  };

  /**
   * Bookkeeping called by the upgrade handler whenever ANY message
   * comes in for this socket. Resets the dead-connection timer.
   * No-op if the socket isn't tracked (e.g. already detached).
   */
  noteInbound = (socket: IMatchSocket): void => {
    const state = this.sockets.get(socket);
    if (!state) return;
    state.lastInboundAt = Date.now();
  };

  /** For how long nobody has been connected; 0 while somebody is. */
  emptyFor = (): number =>
    this.sockets.size > 0 ? 0 : Date.now() - this.emptySince;

  /** Count the wait from now, because somebody is about to connect. */
  noteWanted = (): void => {
    this.emptySince = Date.now();
  };

  /** Number of currently-attached sockets. */
  count = (): number => {
    return this.sockets.size;
  };

  /**
   * Snapshot the currently-attached sockets. Returned as an array so
   * callers can iterate without observing concurrent mutations to the
   * registry (e.g. `closeMatch` walks every socket and detaches each
   * one).
   */
  snapshot = (): readonly IMatchSocket[] => {
    return Array.from(this.sockets.keys());
  };

  /**
   * True iff `playerId` currently has at least one attached socket.
   * Used by host migration to decide which seats survive.
   */
  hasPlayer = (playerId: string): boolean => {
    return Array.from(this.sockets.values()).some(
      (s) => s.playerId === playerId,
    );
  };

  /**
   * Snapshot every connected player id with the wall-clock ms its
   * *earliest* still-attached socket connected. Host
   * migration ranks surviving human seats by connection longevity —
   * the smallest `connectedAt` is the longest-connected player. A
   * player with two tabs is reported once, with the earlier tab's time.
   */
  snapshotConnectedSince = (): ReadonlyMap<string, number> => {
    const earliest = new Map<string, number>();
    for (const state of Array.from(this.sockets.values())) {
      const prior = earliest.get(state.playerId);
      if (prior === undefined || state.connectedAt < prior) {
        earliest.set(state.playerId, state.connectedAt);
      }
    }
    return earliest;
  };
}
