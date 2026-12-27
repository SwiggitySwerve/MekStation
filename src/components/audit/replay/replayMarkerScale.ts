export interface IReplayMarkerScale {
  readonly minSequence: number;
  readonly maxSequence: number;
  /** Exact playhead positions for a recording with a visible event list. */
  readonly positions?: ReadonlyMap<number, number>;
}

export function replayMarkerScale(
  markers: readonly { sequence: number; position: number }[],
): IReplayMarkerScale {
  if (markers.length === 0) return { minSequence: 0, maxSequence: 0 };
  return {
    minSequence: markers[0].sequence,
    maxSequence: markers[markers.length - 1].sequence,
    positions: new Map(
      markers.map(({ sequence, position }) => [sequence, position]),
    ),
  };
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
