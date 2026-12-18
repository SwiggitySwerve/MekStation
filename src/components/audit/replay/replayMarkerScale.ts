/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import type { IGameEvent } from '@/types/gameplay';

export interface IReplayMarkerScale {
  readonly minSequence: number;
  readonly maxSequence: number;
  /** Exact playhead positions for a recording with a visible event list. */
  readonly positions?: ReadonlyMap<number, number>;
}

export function replayMarkerScale(
  markers: readonly { sequence: number; position: number }[],
  keyMoments?: readonly IGameEvent[],
  phaseChanges?: readonly IGameEvent[],
): IReplayMarkerScale {
  if (markers.length > 0) {
    return {
      minSequence: markers[0].sequence,
      maxSequence: markers[markers.length - 1].sequence,
      positions: new Map(
        markers.map(({ sequence, position }) => [sequence, position]),
      ),
    };
  }

  // Overlays can also be rendered without an underlying set of event ticks.
  let minSequence = Infinity;
  let maxSequence = -Infinity;
  for (const events of [keyMoments, phaseChanges]) {
    for (const event of events ?? []) {
      minSequence = Math.min(minSequence, event.sequence);
      maxSequence = Math.max(maxSequence, event.sequence);
    }
  }
  return minSequence === Infinity
    ? { minSequence: 0, maxSequence: 0 }
    : { minSequence, maxSequence };
}

export function replayMarkerPosition(
  sequence: number,
  { positions, minSequence, maxSequence }: IReplayMarkerScale,
): number {
  const position = positions?.get(sequence);
  if (position !== undefined) return position;
  const range = maxSequence - minSequence;
  if (range <= 0) return 0;
  return Math.max(0, Math.min(1, (sequence - minSequence) / range));
}
