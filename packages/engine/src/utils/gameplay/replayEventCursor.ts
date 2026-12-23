/**
 * Replay Event Cursor Selection
 *
 * Single owner for filtering a replay event log to events visible at or
 * before the active replay cursor (`event.sequence <= currentSequence`).
 * Shared across full-page replay visualization and quick-game replay so
 * future combat effects never leak ahead of the scrubber or survive rewind.
 */

export function selectReplayEventsUpToSequence<
  TEvent extends { readonly sequence: number },
>(
  events: readonly TEvent[] | null | undefined,
  currentSequence: number,
): readonly TEvent[] {
  if (!events || events.length === 0) {
    return [];
  }

  return events.filter((event) => event.sequence <= currentSequence);
}
