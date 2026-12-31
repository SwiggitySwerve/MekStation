/**
 * ServerMatchSocketTypes — shared socket interface used by every
 * `ServerMatchHost` collaborator (broadcaster, socket lifecycle, etc.).
 *
 * Lives in its own leaf module so collaborators can import it without
 * pulling in the whole host facade — that keeps the dependency graph
 * acyclic (broadcaster → types; lifecycle → broadcaster + types; facade
 * → all of the above).
 */

/**
 * Minimal interface the host needs from a connected socket. Lets tests
 * inject a `Set<MockSocket>` without standing up a real WebSocket
 * server. In production this is a `ws.WebSocket`.
 */
export interface IMatchSocket {
  /**
   * `compress: false` keeps a message plain. `ws` compresses any other of a
   * kilobyte or more, if the client offered it. Compressed length can betray
   * a secret that shares a message with text somebody else wrote. So every
   * sender has to say which it is.
   */
  send(data: string, options: { readonly compress: boolean }): void;
  close(code?: number, reason?: string): void;
  readonly readyState: number;
  /**
   * Bytes handed to the socket and not yet flushed. Present on
   * `ws.WebSocket`; OPTIONAL here because test doubles do not have
   * one, and its absence is read as "no backpressure signal" rather
   * than as zero. It is the only queue the server has - `send`
   * buffers without limit - so it is what the per-connection bound
   * is measured against.
   */
  readonly bufferedAmount?: number;
  /**
   * A WebSocket ping, on `ws.WebSocket`. Browsers answer it on their own,
   * after everything sent before it has arrived.
   */
  ping?(data: string): void;
}
