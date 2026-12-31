/**
 * KeyMomentMarkers — coloured marks over `<ReplayTimeline>` at kills, crits,
 * ammo cookoffs, pilot hits and falls. They only show where those are: every
 * tap goes to the timeline. `<KeyMomentList>` opens a single moment.
 */

import React, { memo } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { keyMoments } from './keyMoments';
import {
  replayMarkerPosition,
  type IReplayMarkerScale,
} from './replayMarkerScale';

export interface KeyMomentMarkersProps extends IReplayMarkerScale {
  /** Gameplay event log used to derive key moments. */
  readonly events: readonly IGameEvent[];
}

// The marks stay put while the replay steps, so a step does not draw them again.
export const KeyMomentMarkers = memo(function KeyMomentMarkers({
  events,
  minSequence,
  maxSequence,
  positions,
}: KeyMomentMarkersProps): React.ReactElement | null {
  const moments = keyMoments(events);
  if (moments.length === 0) return null;
  const scale = { minSequence, maxSequence, positions };
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      data-testid="key-moment-markers"
    >
      {moments.map((moment) => (
        <span
          key={moment.id}
          data-testid={`key-moment-marker-${moment.id}`}
          data-event-type={moment.type}
          className={`absolute bottom-2 h-5 w-1 -translate-x-1/2 rounded-full bg-current ${moment.color}`}
          style={{
            left: `${replayMarkerPosition(moment.sequence, scale) * 100}%`,
          }}
        />
      ))}
    </div>
  );
});
