/**
 * KeyMomentMarkers — overlay for `<ReplayTimeline>` that renders colored
 * badges at high-value gameplay events (kills, crits, ammo cookoffs,
 * pilot hits, falls). Click a badge to seek the scrubber to that event.
 *
 * Per `add-replay-timeline-markers` (combat-analytics delta —
 * "Replay Timeline Key-Moment Markers Contract").
 */

import React, { useMemo } from 'react';

import { GameEventType, IGameEvent } from '@/types/gameplay';

import {
  replayMarkerPosition,
  type IReplayMarkerScale,
} from './replayMarkerScale';

// =============================================================================
// Types
// =============================================================================

export interface KeyMomentMarkersProps extends IReplayMarkerScale {
  /** Gameplay event log used to derive key moments. */
  readonly events: readonly IGameEvent[];
  /**
   * Seek callback invoked when the user clicks a badge. Receives the
   * 0–1 relative position of the clicked event.
   */
  readonly onSeek: (progress: number) => void;
}

interface KeyMoment {
  readonly id: string;
  readonly sequence: number;
  readonly position: number;
  readonly type: GameEventType;
  readonly color: string;
  readonly label: string;
}

// =============================================================================
// Badges
// =============================================================================

const CRITICAL_HIT = {
  color: 'bg-current text-orange-500 hover:text-orange-400',
  label: 'Critical Hit',
};

/**
 * Badge colour and tooltip name of each key-moment event type. The legacy and
 * resolved critical-hit events share one badge.
 */
const MARKERS: Partial<
  Record<GameEventType, { readonly color: string; readonly label: string }>
> = {
  [GameEventType.UnitDestroyed]: {
    color: 'bg-current text-red-500 hover:text-red-400',
    label: 'Unit Destroyed',
  },
  [GameEventType.CriticalHit]: CRITICAL_HIT,
  [GameEventType.CriticalHitResolved]: CRITICAL_HIT,
  [GameEventType.AmmoExplosion]: {
    color: 'bg-current text-purple-500 hover:text-purple-400',
    label: 'Ammo Explosion',
  },
  [GameEventType.PilotHit]: {
    color: 'bg-current text-yellow-500 hover:text-yellow-400',
    label: 'Pilot Hit',
  },
  [GameEventType.UnitFell]: {
    color: 'bg-current text-tactical-text-muted hover:text-tactical-text',
    label: 'Unit Fell',
  },
};

// =============================================================================
// Component
// =============================================================================

/**
 * Render a colored badge per key-moment event. Memoizes the filtered
 * marker list on the event log and timeline scale so re-renders
 * during scrubbing don't re-walk the full event log.
 */
export function KeyMomentMarkers({
  events,
  minSequence,
  maxSequence,
  positions,
  onSeek,
}: KeyMomentMarkersProps): React.ReactElement | null {
  const moments = useMemo<readonly KeyMoment[]>(() => {
    if (events.length === 0) return [];
    const scale = { minSequence, maxSequence, positions };
    const out: KeyMoment[] = [];
    for (const event of events) {
      const marker = MARKERS[event.type];
      if (!marker) continue;
      out.push({
        id: event.id,
        sequence: event.sequence,
        position: replayMarkerPosition(event.sequence, scale),
        type: event.type,
        color: marker.color,
        label: `${marker.label} — Turn ${event.turn} (#${event.sequence})`,
      });
    }
    return out;
  }, [events, minSequence, maxSequence, positions]);

  if (moments.length === 0) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0"
      data-testid="key-moment-markers"
    >
      {moments.map((moment) => (
        <button
          key={moment.id}
          type="button"
          data-testid={`key-moment-marker-${moment.id}`}
          data-event-type={moment.type}
          className={`rounded-control pointer-events-auto absolute top-0 h-full w-2 cursor-pointer transition-all duration-150 ${
            moment.color
          } opacity-80 hover:scale-110 hover:opacity-100`}
          style={{
            left: `${moment.position * 100}%`,
            transform: 'translateX(-50%)',
          }}
          onClick={(e) => {
            e.stopPropagation();
            onSeek(moment.position);
          }}
          title={moment.label}
        />
      ))}
    </div>
  );
}
