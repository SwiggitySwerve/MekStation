/**
 * Read a combat viewer's head from raw or parsed frames in a test socket.
 *
 * A journal-enabled or rewound host sends each authorized viewer an
 * opaque 32-hex `streamGeneration` on ReplayStart and admits a fresh
 * combat Intent only when `expectedHead` names that generation and the
 * last contiguous delivery number the viewer was sent (-1 before any).
 * A journal-off root host sends no generation, and an Intent with an
 * `expectedHead` would be stale there, so the legacy wire omits it.
 *
 * Read the head once, when the order is issued, while the stream is
 * quiet. A retry resends that same head; it never re-reads it.
 *
 * @spec openspec/specs/multiplayer-server/spec.md
 */

/** Only the two fields observable on the player's wire. */
export interface IViewerHead {
  readonly streamGeneration: string;
  readonly deliveryCursor: number;
}

const STREAM_GENERATION = /^[0-9a-f]{32}$/;

function asRecord(frame: unknown): Record<string, unknown> | null {
  let value = frame;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

/** Discard old numbering on each fresh baseline. A gap pins the cursor. */
export function viewerHeadFromFrames(
  frames: readonly unknown[],
): IViewerHead | undefined {
  let generation: string | undefined;
  const held = new Set<number>();
  for (const raw of frames) {
    const frame = asRecord(raw);
    if (frame === null) continue;
    if (frame.kind === 'ReplayStart') {
      const next =
        typeof frame.streamGeneration === 'string' &&
        STREAM_GENERATION.test(frame.streamGeneration)
          ? frame.streamGeneration
          : undefined;
      if (frame.replacesStream === true || next !== generation) {
        held.clear();
      }
      generation = next;
    } else if (
      frame.kind === 'Event' &&
      typeof frame.deliverySequence === 'number'
    ) {
      held.add(frame.deliverySequence);
    } else if (
      frame.kind === 'ReplayChunk' &&
      Array.isArray(frame.deliverySequences)
    ) {
      for (const sequence of frame.deliverySequences) {
        if (typeof sequence === 'number') held.add(sequence);
      }
    }
  }
  if (generation === undefined) return undefined;
  let deliveryCursor = -1;
  while (held.has(deliveryCursor + 1)) deliveryCursor += 1;
  return { streamGeneration: generation, deliveryCursor };
}
