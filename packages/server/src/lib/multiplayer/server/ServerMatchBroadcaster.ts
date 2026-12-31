/**
 * ServerMatchBroadcaster — fan-out helper for outbound `IServerMessage`
 * envelopes.
 *
 * Owns nothing about lifecycle: callers register sockets when they
 * attach, deregister on detach, and call `broadcast` / `safeSend` to
 * push envelopes. Send failures are swallowed (the heartbeat / close
 * handler is responsible for reaping dead sockets — the broadcaster
 * never throws out of a send).
 */

import type { IMatchSocket } from '@/lib/multiplayer/server/ServerMatchSocketTypes';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { logger } from '@/utils/logger';

/**
 * Per-connection outbound cap, in bytes already handed to the socket
 * and not yet flushed to the network.
 *
 * There is no queue of our own to bound: `send` hands the payload to
 * `ws`, which buffers it without limit. `bufferedAmount` IS the queue,
 * so the bound is a check on it. A megabyte is far more than a healthy
 * client ever holds - frames are small and drain in milliseconds - and
 * far less than a stalled client can grow to in a long match.
 */
export const MAX_BUFFERED_BYTES = 1_048_576;

interface IBehind {
  /** When it fell behind or last made progress. */
  since: number;
  /** The fewest bytes `stuckSince` has seen in its buffer. */
  queued: number;
  /** A catch-up is already on its way. */
  catchingUp: boolean;
  /** `ts` of the first unanswered `Heartbeat` sent since it fell behind. */
  asked?: string;
  /** What it was handed and had confirmed at its last answer: see `isMute`. */
  answered?: { readonly delivered: number; readonly confirmed: number };
}

export class ServerMatchBroadcaster {
  /**
   * Live registry of attached sockets. The lifecycle collaborator owns
   * the `attach`/`detach` calls — the broadcaster only reads this set
   * during fan-out.
   */
  private readonly sockets = new Set<IMatchSocket>();

  /** Connections that lack events: nothing live goes to them. */
  private readonly behind = new Map<IMatchSocket, IBehind>();

  /** Highest viewer delivery number handed to each connection. */
  private readonly deliveredSeq = new Map<IMatchSocket, number>();

  /** Numbered pings per connection: the last sent, the highest answered. */
  private readonly pings = new Map<
    IMatchSocket,
    { sent: number; answered: number }
  >();

  /**
   * Register a socket so subsequent `broadcast` calls reach it.
   * Idempotent — re-registering the same socket is a no-op.
   */
  register = (socket: IMatchSocket): void => {
    this.sockets.add(socket);
  };

  /**
   * Drop a socket from the fan-out set. Idempotent. Does NOT close the
   * underlying socket — that's the caller's responsibility.
   */
  unregister = (socket: IMatchSocket): void => {
    this.sockets.delete(socket);
    // Clear the side-tables too. They are keyed by socket identity,
    // and a detached socket never comes back - keeping its row would
    // leak one entry per connection for the life of the match.
    this.behind.delete(socket);
    this.deliveredSeq.delete(socket);
    this.pings.delete(socket);
  };

  /**
   * True once this connection's outbound buffer passed the cap. A
   * behind connection receives no further live frames: resuming
   * mid-stream would leave a HOLE in its event sequence, which is
   * worse than a gap it knows about. Once its buffer has drained, the
   * viewer's next receipt replays it from `deliveredCursor`. The
   * lifecycle reaps one that never gets that far.
   */
  isBehind = (socket: IMatchSocket): boolean => {
    return this.behind.has(socket);
  };

  /**
   * Since when a behind connection has made no progress: it fell behind, its
   * queue was seen shorter than ever since, or it answered a ping. Undefined
   * when not behind.
   */
  stuckSince = (socket: IMatchSocket): number | undefined => {
    const state = this.behind.get(socket);
    if (!state) return undefined;
    const queued = socket.bufferedAmount ?? 0;
    if (queued < state.queued) {
      state.since = Date.now();
      state.queued = queued;
    }
    return state.since;
  };

  /**
   * An answer to the ping after a part of a replay: that part arrived. `ws`
   * lowers `bufferedAmount` only once everything waiting is written, so on a
   * slow link this is the only sign of progress. Only a ping that was sent
   * and not answered yet counts, so made-up answers hold no connection open.
   * Whole numbers only: there are endless fractions between two of them.
   */
  notePong = (socket: IMatchSocket, data: unknown): void => {
    const pings = this.pings.get(socket);
    const answer = Number(String(data));
    if (!pings || !Number.isInteger(answer)) return;
    if (answer <= pings.answered || answer > pings.sent) return;
    pings.answered = answer;
    const state = this.behind.get(socket);
    if (state) state.since = Date.now();
  };

  /** A `Heartbeat` with this `ts` was sent. The answer to it is awaited. */
  noteHeartbeatSent = (socket: IMatchSocket, ts: string): void => {
    const state = this.behind.get(socket);
    if (state) state.asked ??= ts;
  };

  /**
   * Whether this `Heartbeat` of a behind connection answers the one that is
   * awaited. The page's own code answers, message after message, so it has
   * then handled all it was handed before. A pong shows only that this
   * arrived: the browser sends it while the page is busy.
   */
  claimAnswer = (socket: IMatchSocket, ts: string): boolean => {
    const state = this.behind.get(socket);
    if (state?.asked !== ts) return false;
    delete state.asked;
    return true;
  };

  /**
   * Whether a behind connection confirms nothing although its page handles
   * what it is handed. Ask at each answer, with the last number its viewer
   * confirmed. Receipts the page had sent come before the answer, so true
   * from the second answer on if nothing was handed or confirmed in between.
   */
  isMute = (socket: IMatchSocket, confirmed: number): boolean => {
    const state = this.behind.get(socket);
    if (!state) return false;
    const last = state.answered;
    const delivered = this.deliveredCursor(socket) ?? -1;
    state.answered = { delivered, confirmed };
    return last?.delivered === delivered && last.confirmed === confirmed;
  };

  /**
   * Claim the catch-up of a connection whose buffer has drained. `owed`: it
   * lacks events even if it is not behind, because its viewer was isolated.
   * True once per time: a client acknowledges every event on its own, and
   * each of those receipts asks here. The connection is behind until
   * `resume`, so nothing live overtakes what it lacks.
   */
  claimCatchUp = (socket: IMatchSocket, owed = false): boolean => {
    if (owed) this.fallBehind(socket);
    const state = this.behind.get(socket);
    if (!state || state.catchingUp || isSaturated(socket)) return false;
    state.catchingUp = true;
    return true;
  };

  /** Whether a claimed catch-up still has to run. */
  isCatchingUp = (socket: IMatchSocket): boolean => {
    return this.behind.get(socket)?.catchingUp === true;
  };

  /**
   * Live frames may follow again: a replay of what it lacks goes out now.
   * True when that is a claimed catch-up.
   */
  resume = (socket: IMatchSocket): boolean => {
    const claimed = this.isCatchingUp(socket);
    this.behind.delete(socket);
    return claimed;
  };

  /** This connection lacks events: nothing live until its catch-up. */
  fallBehind = (socket: IMatchSocket): void => {
    if (this.behind.has(socket)) return;
    this.behind.set(socket, {
      since: Date.now(),
      queued: socket.bufferedAmount ?? 0,
      catchingUp: false,
    });
  };

  /**
   * Whether this connection may be handed one more frame - and the ONE
   * place the bound is applied.
   *
   * Both halves of the bound live here so every fan-out path shares
   * them: a connection already behind is refused outright, and a
   * connection whose buffer has just passed the cap is moved into the
   * behind set and refused from now on. A refusal means the frame was
   * OWED and lost, never that it was withheld - so a caller that
   * numbers its frames per viewer asks this LAST, after the number is
   * assigned, and the unfilled number is what tells the viewer's rejoin
   * where to resume (see the call site in `ServerMatchHostEvents`).
   *
   * Both `broadcast` and the per-viewer event fan-out ask here, so a
   * stalled viewer is bounded on either path.
   */
  admitForSend = (socket: IMatchSocket): boolean => {
    if (this.behind.has(socket)) return false;
    if (isSaturated(socket)) {
      this.fallBehind(socket);
      return false;
    }
    return true;
  };

  /**
   * The highest delivery number handed to this connection, live or in a
   * replay - the cursor its catch-up resumes from. Undefined when no
   * numbered event was handed to it yet.
   */
  deliveredCursor = (socket: IMatchSocket): number | undefined => {
    return this.deliveredSeq.get(socket);
  };

  /** The numbers start again: until a replay, no connection holds any. */
  forgetDelivered = (): void => {
    this.deliveredSeq.clear();
  };

  /** A client joined with everything up to this delivery number. */
  noteHeld = (socket: IMatchSocket, deliverySequence: number): void => {
    if (this.sockets.has(socket))
      this.deliveredSeq.set(socket, deliverySequence);
  };

  /**
   * Send to every attached socket. Failures (closed socket, etc.) are
   * swallowed — the heartbeat timer will reap dead sockets.
   */
  broadcast = (message: IServerMessage): void => {
    const payload = JSON.stringify(message);
    this.sockets.forEach((socket) => {
      // One slow consumer must not grow the server's memory, and must
      // not delay anyone else. The bound itself lives in `admitForSend`
      // so this path and the per-viewer event fan-out share it.
      if (!this.admitForSend(socket)) return;
      try {
        socket.send(payload, { compress: false });
        this.noteDelivered(socket, message);
      } catch {
        // Socket is dead — let the heartbeat / close handler clean up.
      }
    });
  };

  /**
   * Send to a single socket, swallowing send errors. Used for join +
   * replay paths where we don't want a single bad socket to throw out
   * of the upgrade handler. `compress` only what hides nothing: see
   * `IMatchSocket.send`.
   */
  safeSend = (
    socket: IMatchSocket,
    message: IServerMessage,
    compress = false,
  ): void => {
    let payload: string;
    try {
      payload = JSON.stringify(message);
    } catch (error) {
      traceSendFailure(message, socket, error, 'serialize');
      return;
    }

    try {
      traceSendAttempt(message, socket, payload.length);
      if (process.env.MULTIPLAYER_SOCKET_TRACE !== '1') {
        socket.send(payload, { compress });
        this.noteDelivered(socket, message);
        return;
      }
      const callbackSocket = socket as IMatchSocket & {
        send(
          data: string,
          options: { compress: boolean },
          cb?: (error?: Error) => void,
        ): void;
      };
      callbackSocket.send(payload, { compress }, (error?: Error) => {
        traceSendResult(message, socket, error);
      });
      this.noteDelivered(socket, message);
    } catch (error) {
      // It lacks this event now, and only the server knows: the page is told
      // in its next heartbeat of what it was handed, and that is not this.
      if (this.sockets.has(socket) && deliverySequencesOf(message).length > 0)
        this.fallBehind(socket);
      traceSendFailure(message, socket, error, 'send');
    }
  };

  /**
   * Called AFTER a send that did not throw: the cursor is what this
   * connection was given, not what we tried to give it. A replay that
   * replaces the stream numbers it from the start again. A replay may
   * carry a late reveal's high number first, so the highest one counts.
   * A closed `ws` does not throw: nothing is kept for one that left.
   */
  private noteDelivered(socket: IMatchSocket, message: IServerMessage): void {
    if (!this.sockets.has(socket)) return;
    if (message.kind === 'ReplayStart' && message.replacesStream)
      this.deliveredSeq.delete(socket);
    for (const sequence of deliverySequencesOf(message))
      if (sequence > (this.deliveredSeq.get(socket) ?? -1))
        this.deliveredSeq.set(socket, sequence);
    if (message.kind !== 'ReplayChunk' || !socket.ping) return;
    const pings = this.pings.get(socket) ?? { sent: 0, answered: 0 };
    pings.sent += 1;
    this.pings.set(socket, pings);
    socket.ping(String(pings.sent));
  }
}

function traceSendAttempt(
  message: IServerMessage,
  socket: IMatchSocket,
  byteLength: number,
): void {
  if (process.env.MULTIPLAYER_SOCKET_TRACE !== '1') return;
  logger.info(
    `[mp-socket:trace] send kind=${message.kind} readyState=${socket.readyState} bytes=${byteLength}`,
  );
}

function traceSendFailure(
  message: IServerMessage,
  socket: IMatchSocket,
  error: unknown,
  stage: 'serialize' | 'send',
): void {
  if (process.env.MULTIPLAYER_SOCKET_TRACE !== '1') return;
  logger.error(
    `[mp-socket:trace] send ${stage} failed kind=${message.kind} readyState=${socket.readyState}`,
    error,
  );
}

function traceSendResult(
  message: IServerMessage,
  socket: IMatchSocket,
  error: Error | undefined,
): void {
  if (process.env.MULTIPLAYER_SOCKET_TRACE !== '1') return;
  if (error) {
    logger.error(
      `[mp-socket:trace] send callback failed kind=${message.kind} readyState=${socket.readyState}`,
      error,
    );
    return;
  }
  logger.info(
    `[mp-socket:trace] send flushed kind=${message.kind} readyState=${socket.readyState}`,
  );
}

/**
 * Whether this connection's outbound buffer has passed the cap.
 *
 * `bufferedAmount` is optional on `IMatchSocket` because test doubles
 * and non-`ws` sockets do not have one. Absent means "no backpressure
 * signal", which is read as healthy - inventing saturation for a socket
 * that cannot report it would disconnect every mock in the suite.
 */
export function isSaturated(socket: IMatchSocket): boolean {
  const buffered = socket.bufferedAmount;
  return typeof buffered === 'number' && buffered > MAX_BUFFERED_BYTES;
}

/** The viewer delivery numbers a frame carries; none for other frames. */
function deliverySequencesOf(message: IServerMessage): readonly number[] {
  if (message.kind === 'ReplayChunk') return message.deliverySequences ?? [];
  return message.kind === 'Event' && message.deliverySequence !== undefined
    ? [message.deliverySequence]
    : [];
}
