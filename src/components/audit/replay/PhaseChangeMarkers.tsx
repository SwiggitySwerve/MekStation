/**
 * PhaseChangeMarkers — overlay for `<ReplayTimeline>` that renders
 * dotted vertical lines at every `TurnStarted` and `PhaseChanged`
 * event. Hovering a line reveals a tooltip with the turn number and
 * human-readable phase name (e.g. "Turn 7 — Weapon Attack").
 *
 * Per `add-replay-timeline-markers` (combat-analytics delta —
 * "Replay Timeline Key-Moment Markers Contract").
 *
 * @spec openspec/changes/add-replay-timeline-markers/specs/combat-analytics/spec.md
 */

import React, { useMemo } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import {
  derivePhaseChangeMarkers,
  formatPhaseMarkerTitle,
  type PhaseMarker,
  type PhaseMarkerKind,
} from './phaseChangeMarkers.helpers';

// =============================================================================
// Types
// =============================================================================

export interface PhaseChangeMarkersProps {
  /** Gameplay event log used to derive phase / turn boundaries. */
  readonly events: readonly IGameEvent[];
  /** Lower bound of the timeline range (inclusive). */
  readonly minSequence: number;
  /** Upper bound of the timeline range (inclusive). */
  readonly maxSequence: number;
  /** Optional class names appended to the overlay container. */
  readonly className?: string;
}

const MARKER_CLASS_BY_KIND: Readonly<Record<PhaseMarkerKind, string>> = {
  turn: 'pointer-events-auto absolute top-0 h-full w-0.5 border-l-2 border-dashed border-slate-200/80 hover:border-white',
  phase:
    'pointer-events-auto absolute top-0 h-full w-px border-l border-dotted border-slate-400/60 hover:border-slate-200',
};

// =============================================================================
// Component
// =============================================================================

/**
 * Render a vertical boundary line per turn / phase transition. Turn boundaries
 * render with a heavier dashed divider, while intra-turn phase boundaries stay
 * subtle dotted lines behind key-moment markers.
 */
export function PhaseChangeMarkers({
  events,
  minSequence,
  maxSequence,
  className = '',
}: PhaseChangeMarkersProps): React.ReactElement | null {
  const markers = useMemo<readonly PhaseMarker[]>(
    () => derivePhaseChangeMarkers(events, minSequence, maxSequence),
    [events, minSequence, maxSequence],
  );

  if (markers.length === 0) return null;

  return (
    <div
      className={`pointer-events-none absolute inset-0 ${className}`}
      data-testid="phase-change-markers"
    >
      {markers.map((marker) => (
        <div
          key={marker.id}
          data-testid={`phase-change-marker-${marker.id}`}
          data-marker-kind={marker.kind}
          data-phase={marker.phase}
          data-turn={marker.turn}
          // pointer-events-auto on the line itself so the hover tooltip
          // (browser-native title) reveals on the marker, not the empty
          // space around it.
          className={MARKER_CLASS_BY_KIND[marker.kind]}
          style={{
            left: `${marker.position * 100}%`,
            transform: 'translateX(-50%)',
          }}
          title={formatPhaseMarkerTitle(marker)}
        />
      ))}
    </div>
  );
}

export default PhaseChangeMarkers;
