/**
 * The count of socket frames delivered and not yet painted, shared by the
 * browser observers of the performance and backpressure packs.
 */

/** Defines `window.__E2E_COUNT_PENDING_FRAME__`; runs in the page. */
export function installPendingFrameCounter(): void {
  // Adds the frame now, and at the next animation frame takes off that one
  // frame and its own bytes before calling `painted`.
  window.__E2E_COUNT_PENDING_FRAME__ = (depth, bytes, painted) => {
    depth.pendingEnvelopes += 1;
    depth.pendingBytes += bytes;
    depth.peakPendingEnvelopes = Math.max(
      depth.peakPendingEnvelopes,
      depth.pendingEnvelopes,
    );
    depth.peakPendingBytes = Math.max(
      depth.peakPendingBytes,
      depth.pendingBytes,
    );
    requestAnimationFrame(() => {
      depth.pendingEnvelopes -= 1;
      depth.pendingBytes -= bytes;
      painted();
    });
  };
}
