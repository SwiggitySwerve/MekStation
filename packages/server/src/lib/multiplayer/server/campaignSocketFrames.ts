/**
 * Wire helpers for the campaign and match socket binders. `errorFrame` is
 * the campaign one and puts the raw reason on the wire; the match binder
 * passes its own error-frame builder instead.
 */
import type { IErrorCode, IServerMessage } from '@/types/multiplayer/Protocol';

import { nowIso } from '@/types/multiplayer/Protocol';

import type { IMatchSocket } from './ServerMatchSocketTypes';

/** Build one Error frame for a campaign socket. */
export function errorFrame(
  matchId: string,
  code: IErrorCode,
  reason: string,
  intentId?: string,
): Extract<IServerMessage, { kind: 'Error' }> {
  return {
    kind: 'Error',
    matchId,
    ts: nowIso(),
    code,
    reason,
    ...(intentId ? { intentId } : {}),
  };
}

/** Write one frame to an open socket; a failed write is dropped. */
export function send(socket: IMatchSocket, message: IServerMessage): void {
  if (socket.readyState !== 1) return;
  try {
    socket.send(JSON.stringify(message));
  } catch {
    // A downstream socket is allowed to fail; the SOURCE is not allowed
    // to fail with it. A real socket throws from send when it is closing
    // or already closed, and this helper is called from the close path
    // itself - which runs inside a catch handler, so a throw here would
    // escape the handler entirely and surface as an unhandled rejection
    // in the source process. One-way data flow means a consumer can lose
    // frames, never that it can throw into the server.
  }
}

/** Decode one inbound socket payload as JSON, or say why it cannot be. */
export function parseJsonPayload(
  data: unknown,
): { ok: true; value: unknown } | { ok: false; reason: string } {
  const text = payloadToString(data);
  if (text == null) {
    return { ok: false, reason: 'unsupported-payload' };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, reason: 'malformed-json' };
  }
}

/** The payload as text, or null when it is not a string or byte form. */
function payloadToString(data: unknown): string | null {
  if (typeof data === 'string') return data;
  if (data instanceof Buffer) return data.toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  if (Array.isArray(data) && data.every((item) => item instanceof Buffer)) {
    return Buffer.concat(data).toString('utf8');
  }
  return null;
}

/** Build one Close frame carrying `reason` as given. */
export function closeFrame(
  matchId: string,
  code: IErrorCode,
  reason: string,
): Extract<IServerMessage, { kind: 'Close' }> {
  return {
    kind: 'Close',
    matchId,
    ts: nowIso(),
    code,
    reason,
  };
}

/**
 * Build a binder's refuse-and-close step: send the Error frame made by
 * `toErrorFrame`, then a Close frame, close the socket with 1008 and run
 * `cleanup`. The Close frame and the socket close carry `reason` as given.
 */
export function typedCloser(
  toErrorFrame: (
    matchId: string,
    code: IErrorCode,
    reason: string,
  ) => IServerMessage,
) {
  return ({
    socket,
    matchId,
    cleanup,
    code,
    reason,
  }: {
    socket: IMatchSocket;
    matchId: string;
    cleanup: () => void;
    code: IErrorCode;
    reason: string;
  }): void => {
    send(socket, toErrorFrame(matchId, code, reason));
    send(socket, closeFrame(matchId, code, reason));
    socket.close(1008, reason);
    cleanup();
  };
}
