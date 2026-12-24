/**
 * Quick Game Replay Panel
 *
 * Composed replay panel for the quick-game results page. Drives the
 * existing `<HexMapDisplay>` from `useHexMapStateFromEvents` over the
 * in-memory `game.events` log, with playback state owned by
 * `useSharedReplayPlayer`.
 *
 * The standalone replay page accepts local event files. This panel
 * already has the selected recording.
 */

import React from 'react';

import { ReplayFooter } from '@/components/audit/replay/GameReplayPage.footer';
import { ReplayVisualization } from '@/components/audit/replay/GameReplayPage.visualization';
import { useReplayCurrentLine } from '@/components/audit/replay/useReplayCurrentLine';
import { useReplayDesignNames } from '@/components/audit/replay/useReplayDesignNames';
import { Card } from '@/components/ui';
import {
  useHexMapStateFromEvents,
  useReplayMovementAnimations,
  useSharedReplayPlayer,
} from '@/hooks/replay';
import { IGameEvent } from '@/types/gameplay';

// =============================================================================
// Types
// =============================================================================

export interface IQuickGameReplayPanelProps {
  /** Game ID — passed through to `useSharedReplayPlayer`. */
  readonly gameId: string;
  /** In-memory game event log (typically `game.events`). */
  readonly events: readonly IGameEvent[];
}

// =============================================================================
// Component
// =============================================================================

/**
 * Renders the in-page replay viewer for a completed quick-game.
 *
 * Composition:
 * - `useSharedReplayPlayer({ gameId, events })` owns scrubber + playback
 *   state. The panel never instantiates a separate replay state machine
 *   (per spec scenario "Scrubber state is owned by useSharedReplayPlayer").
 * - `useHexMapStateFromEvents(events, currentSequence)` projects the
 *   event log up to the current scrubber position into hex-map tokens +
 *   terrain.
 * - The standalone and results pages share the replay footer, including
 *   its event markers, controls and current stage.
 *
 * Empty-events guard: when `events.length === 0` (the encounter ended
 * without persisting an event log) the panel renders a friendly
 * placeholder instead of mounting the player.
 */
export function QuickGameReplayPanel({
  gameId,
  events,
}: IQuickGameReplayPanelProps): React.ReactElement {
  const replay = useSharedReplayPlayer({ gameId, events });
  // The Replay Library opens campaign battles here.
  const namedEvents = useReplayDesignNames(events);
  const currentLine = useReplayCurrentLine(namedEvents, replay.currentIndex);

  // Pure projection — re-derives on every `currentSequence` tick. The
  // hook is memoized internally so the projection only re-walks the
  // event log when `currentSequence` actually changes.
  const hexMapState = useHexMapStateFromEvents(
    namedEvents,
    replay.currentSequence,
  );

  // Per `add-replay-step-and-effect-animations` (tactical-map-interface
  // delta — "Replay Movement Step Animation Playback"): drive the
  // shared `useAnimationQueue` from the same event log + cursor so
  // tokens visually walk through their step chains during scrub. The
  // `mapId` is scoped to this surface so it never collides with a co-
  // mounted live-play queue.
  useReplayMovementAnimations(events, replay.currentSequence, {
    mapId: 'quickgame-replay',
  });

  // Empty-events guard. Rendered before the player UI because there's
  // nothing useful to show when the log is empty.
  if (events.length === 0) {
    return (
      <Card className="m-4 p-8 text-center">
        <p className="text-text-theme-secondary">
          No events were recorded for this encounter.
        </p>
        <p className="text-text-theme-muted mt-2 text-xs">
          Replay is unavailable.
        </p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col" data-testid="quickgame-replay-panel">
      {/* The map fills this box, so the box needs a height of its own. */}
      <div className="bg-surface-base/30 flex h-[60dvh] min-h-80 items-center justify-center overflow-hidden">
        {hexMapState.tokens.length > 0 ? (
          <ReplayVisualization
            // Its own animation queue: a live battle on the same page must
            // never wait for the replay.
            mapId="quickgame-replay"
            hexMapState={hexMapState}
            replay={replay}
            events={namedEvents}
          />
        ) : (
          <div className="p-6 text-center">
            <p className="text-text-theme-secondary">
              Waiting for unit roster…
            </p>
            <p className="text-text-theme-muted mt-2 text-xs">
              Step forward to load the first frame.
            </p>
          </div>
        )}
      </div>

      <ReplayFooter
        replay={replay}
        events={events}
        currentLine={currentLine}
        showEventCount
      />
    </div>
  );
}

export default QuickGameReplayPanel;
