/**
 * ReplayTimeline Component
 * Horizontal timeline scrubber with event markers and seek functionality.
 *
 * @spec openspec/specs/audit-timeline/spec.md
 */

import React, { useRef, useState } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { type IEventMarker } from '@/hooks/audit';
import { EventCategory } from '@/types/events';

import { KeyMomentMarkers } from './KeyMomentMarkers';
import { PhaseChangeMarkers } from './PhaseChangeMarkers';

// =============================================================================
// Types
// =============================================================================

export interface ReplayTimelineProps {
  /** Current progress (0-1) */
  progress: number;
  /** Event markers to display on timeline */
  markers: readonly IEventMarker[];
  /** Seek handler - called with progress value (0-1) */
  onSeek: (progress: number) => void;
  /** Current sequence number for display */
  currentSequence: number;
  /** Optional additional class names */
  className?: string;
  /**
   * Per `add-replay-timeline-markers` (combat-analytics delta):
   * gameplay event log used to derive key-moment + phase-change marker
   * overlays. When provided, the timeline composes
   * `<KeyMomentMarkers>` and `<PhaseChangeMarkers>` above the existing
   * track. When omitted (e.g. existing audit-store consumers), no
   * overlay renders.
   */
  keyMoments?: readonly IGameEvent[];
  phaseChanges?: readonly IGameEvent[];
}

// =============================================================================
// Category Colors
// =============================================================================

const CATEGORY_COLORS: Record<EventCategory, string> = {
  [EventCategory.Game]: 'bg-amber-500',
  [EventCategory.Campaign]: 'bg-cyan-500',
  [EventCategory.Pilot]: 'bg-emerald-500',
  [EventCategory.Repair]: 'bg-violet-500',
  [EventCategory.Award]: 'bg-rose-500',
  [EventCategory.Meta]: 'bg-slate-400',
};

const CATEGORY_HOVER_COLORS: Record<EventCategory, string> = {
  [EventCategory.Game]: 'hover:bg-amber-400',
  [EventCategory.Campaign]: 'hover:bg-cyan-400',
  [EventCategory.Pilot]: 'hover:bg-emerald-400',
  [EventCategory.Repair]: 'hover:bg-violet-400',
  [EventCategory.Award]: 'hover:bg-rose-400',
  [EventCategory.Meta]: 'hover:bg-slate-300',
};

// =============================================================================
// Sequence-range helpers
// =============================================================================

/**
 * Compute the lowest sequence across the union of `primary` and
 * `secondary` event arrays. Used to align the key-moment + phase-change
 * overlays to a common timeline range so badges and dotted lines line
 * up with each other (and with the underlying audit-style markers).
 */
function resolveMinSequence(
  primary: readonly IGameEvent[],
  secondary: readonly IGameEvent[] | undefined,
): number {
  let min = Infinity;
  for (const e of primary) if (e.sequence < min) min = e.sequence;
  if (secondary !== undefined) {
    for (const e of secondary) if (e.sequence < min) min = e.sequence;
  }
  return min === Infinity ? 0 : min;
}

/**
 * Mirror of `resolveMinSequence` for the upper bound.
 */
function resolveMaxSequence(
  primary: readonly IGameEvent[],
  secondary: readonly IGameEvent[] | undefined,
): number {
  let max = -Infinity;
  for (const e of primary) if (e.sequence > max) max = e.sequence;
  if (secondary !== undefined) {
    for (const e of secondary) if (e.sequence > max) max = e.sequence;
  }
  return max === -Infinity ? 0 : max;
}

// =============================================================================
// Component
// =============================================================================

export function ReplayTimeline({
  progress,
  markers,
  onSeek,
  currentSequence,
  className = '',
  keyMoments,
  phaseChanges,
}: ReplayTimelineProps): React.ReactElement {
  const pointer = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [hoveredMarker, setHoveredMarker] = useState<IEventMarker | null>(null);

  function seekAt(event: React.PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (width > 0)
      onSeek(Math.max(0, Math.min(1, (event.clientX - left) / width)));
  }

  function startScrub(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || pointer.current !== null)
      return;
    const target = event.target as Element;
    pointer.current = event.pointerId;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
    setHoveredMarker(null);
    const marker = target.closest<HTMLElement>('[data-replay-marker]');
    if (marker) onSeek(Number(marker.dataset.replayMarker));
    else seekAt(event);
  }

  function endScrub(event: React.PointerEvent<HTMLDivElement>) {
    if (pointer.current !== event.pointerId) return;
    pointer.current = null;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function onScrubKey(event: React.KeyboardEvent<HTMLDivElement>) {
    // Every replay marker corresponds to one event, independent of the
    // event's original sequence number. Do not also run page shortcuts.
    const step = 1 / Math.max(1, markers.length - 1);
    let value: number;
    switch (event.key) {
      case 'Home':
        value = 0;
        break;
      case 'End':
        value = 1;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        value = progress + step;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        value = progress - step;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    onSeek(Math.max(0, Math.min(1, value)));
  }

  return (
    <div className={`relative ${className}`}>
      {/* Timeline Track */}
      <div className="relative">
        <div
          className={`bg-surface-base/60 border-border-theme-subtle focus-visible:ring-accent relative h-8 cursor-pointer touch-none overflow-hidden rounded-lg border select-none focus-visible:ring-2 focus-visible:outline-none ${isDragging ? 'ring-accent/30 ring-2' : 'hover:bg-surface-base/80'}`}
          tabIndex={0}
          onPointerDown={startScrub}
          onPointerMove={(event) => {
            if (pointer.current === event.pointerId) seekAt(event);
          }}
          onPointerUp={endScrub}
          onPointerCancel={endScrub}
          onLostPointerCapture={endScrub}
          onKeyDown={onScrubKey}
          role="slider"
          aria-label="Timeline scrubber"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          aria-valuetext={`Event ${currentSequence}, ${Math.round(progress * 100)}%`}
        >
          {/* Progress Fill */}
          <div
            className="from-accent/40 to-accent/60 absolute inset-y-0 left-0 bg-gradient-to-r"
            style={{ width: `${progress * 100}%` }}
          />

          {/* Phase / turn boundary overlay (renders behind key-moment
            badges; subtle dotted lines). Only present when the
            consumer passed gameplay events. */}
          {phaseChanges !== undefined && phaseChanges.length > 0 && (
            <PhaseChangeMarkers
              events={phaseChanges}
              minSequence={resolveMinSequence(phaseChanges, keyMoments)}
              maxSequence={resolveMaxSequence(phaseChanges, keyMoments)}
            />
          )}

          {/* Event Markers */}
          <div className="absolute inset-0 flex items-center">
            {markers.map((marker) => {
              const isCurrentEvent = marker.sequence === currentSequence;
              const categoryColor =
                CATEGORY_COLORS[marker.category] ||
                CATEGORY_COLORS[EventCategory.Meta];
              const hoverColor =
                CATEGORY_HOVER_COLORS[marker.category] ||
                CATEGORY_HOVER_COLORS[EventCategory.Meta];

              return (
                <div
                  key={marker.id}
                  className={`absolute w-1.5 cursor-pointer rounded-full transition-all duration-150 ${categoryColor} ${hoverColor} ${isCurrentEvent ? 'h-6 shadow-lg ring-2 ring-white/50' : 'h-3 opacity-70 hover:h-5 hover:opacity-100'} `}
                  style={{
                    left: `${marker.position * 100}%`,
                    transform: 'translateX(-50%)',
                  }}
                  data-replay-marker={marker.position}
                  onMouseEnter={() => setHoveredMarker(marker)}
                  onMouseLeave={() => setHoveredMarker(null)}
                  title={marker.label}
                />
              );
            })}
          </div>

          {/* Current Position Indicator (Playhead) */}
          <div
            className={`absolute top-0 bottom-0 w-0.5 bg-white shadow-lg ${isDragging ? 'w-1' : ''} `}
            style={{
              left: `${progress * 100}%`,
              transform: 'translateX(-50%)',
            }}
          >
            {/* Playhead Handle */}
            <div
              className={`border-accent absolute -top-1 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full border-2 bg-white shadow-md transition-transform duration-150 ${isDragging ? 'scale-125' : 'hover:scale-110'} `}
            />
          </div>
        </div>

        {/* Key-moment overlay (kills / crits / ammo / pilot hits /
            falls). Click a badge to seek to that event. */}
        {keyMoments !== undefined && keyMoments.length > 0 && (
          <KeyMomentMarkers
            events={keyMoments}
            minSequence={resolveMinSequence(keyMoments, phaseChanges)}
            maxSequence={resolveMaxSequence(keyMoments, phaseChanges)}
            onSeek={onSeek}
          />
        )}
      </div>

      {/* Marker Tooltip */}
      {hoveredMarker && (
        <div
          className="bg-surface-raised/95 border-border-theme-subtle text-text-theme-primary pointer-events-none absolute -top-10 z-10 rounded-md border px-2 py-1 text-xs whitespace-nowrap shadow-xl backdrop-blur-sm"
          style={{
            left: `${hoveredMarker.position * 100}%`,
            transform: 'translateX(-50%)',
          }}
        >
          <span className="font-medium">{hoveredMarker.type}</span>
          <span className="text-text-theme-muted ml-1.5">
            #{hoveredMarker.sequence}
          </span>
        </div>
      )}

      {/* Time/Progress Indicators */}
      <div className="text-text-theme-muted mt-1 flex justify-between text-xs">
        <span>Start</span>
        <span className="font-mono">
          {Math.round(progress * 100)}%
          <span className="text-text-theme-secondary ml-2">
            Seq #{currentSequence}
          </span>
        </span>
        <span>End</span>
      </div>
    </div>
  );
}

export default ReplayTimeline;
