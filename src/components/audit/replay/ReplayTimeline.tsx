import React, { useMemo, useRef, useState } from 'react';
/**
 * ReplayTimeline Component
 * Horizontal timeline scrubber with event markers and seek functionality.
 */

import type { IEventMarker } from '@/hooks/replay';
import type { IGameEvent } from '@/types/gameplay';

import { BattleWindow } from '@/components/gameplay/compactBattle/BattleWindow';

import { KeyMomentMarkers } from './KeyMomentMarkers';
import { PhaseChangeMarkers } from './PhaseChangeMarkers';
import { replayMarkerScale } from './replayMarkerScale';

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
  /** Gameplay event log, for the key-moment and phase-change overlays. */
  events: readonly IGameEvent[];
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
  events,
}: ReplayTimelineProps): React.ReactElement {
  const pointer = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [hoveredMarker, setHoveredMarker] = useState<IEventMarker | null>(null);

  const scale = useMemo(() => replayMarkerScale(markers), [markers]);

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
          className={`border-edge-press focus-visible:ring-accent rounded-control relative h-11 cursor-pointer touch-none overflow-hidden border select-none focus-visible:ring-2 focus-visible:outline-none ${isDragging ? 'ring-accent/30 ring-2' : 'hover:border-accent'}`}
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
          aria-label="Timeline Scrubber"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          aria-valuetext={`Event ${currentSequence}, ${Math.round(progress * 100)}%`}
        >
          {/* Progress Fill */}
          <div
            className="bg-accent/40 absolute inset-y-0 left-0"
            style={{ width: `${progress * 100}%` }}
          />

          {/* Phase / turn boundary overlay (renders behind key-moment
            badges; subtle dotted lines). Only present when the
            consumer passed gameplay events. */}
          {events.length > 0 && (
            <PhaseChangeMarkers events={events} {...scale} />
          )}

          {/* Event Markers */}
          <div className="absolute inset-0 flex items-center">
            {markers.map((marker) => {
              const isCurrentEvent = marker.sequence === currentSequence;

              // Growing over time only under the pointer: each frame of it makes
              // the browser sort the whole board into layers again.
              return (
                <div
                  key={marker.id}
                  className={`absolute w-px cursor-pointer rounded-full bg-current text-amber-500 hover:text-amber-400 hover:transition-all hover:duration-150 ${isCurrentEvent ? 'h-6 ring-2 ring-white/50' : 'h-2 opacity-50 hover:h-5 hover:opacity-100'} `}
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
            className={`absolute top-0 bottom-0 w-0.5 bg-current ${isDragging ? 'w-1' : ''} `}
            style={{
              left: `${progress * 100}%`,
              transform: 'translateX(-50%)',
            }}
          >
            {/* Playhead Handle */}
            <div
              className={`border-accent absolute -top-1 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full border-2 bg-current transition-transform duration-150 ${isDragging ? 'scale-125' : 'hover:scale-110'} `}
            />
          </div>
        </div>

        {/* Key-moment overlay (kills / crits / ammo / pilot hits /
            falls). Click a badge to seek to that event. */}
        {events.length > 0 && (
          <KeyMomentMarkers events={events} {...scale} onSeek={onSeek} />
        )}
      </div>

      {/* Marker Tooltip */}
      {hoveredMarker && (
        <BattleWindow
          at="playback"
          className="text-text-theme-primary rounded-control pointer-events-none absolute -top-10 z-10 border px-2 py-1 text-xs whitespace-nowrap"
          style={{
            left: `${hoveredMarker.position * 100}%`,
            transform: 'translateX(-50%)',
          }}
        >
          <span className="font-normal">{hoveredMarker.type}</span>
          <span className="text-text-theme-muted ml-1">
            #{hoveredMarker.sequence}
          </span>
        </BattleWindow>
      )}

      {/* Time/Progress Indicators */}
      <div className="text-text-theme-muted mt-1 flex justify-between text-xs">
        <span>Start</span>
        <span className="font-mono">
          {Math.round(progress * 100)}%
          <span
            className="text-text-theme-secondary ml-2"
            title="Sequence number in the original recording"
          >
            Seq #{currentSequence}
          </span>
        </span>
        <span>End</span>
      </div>
    </div>
  );
}
