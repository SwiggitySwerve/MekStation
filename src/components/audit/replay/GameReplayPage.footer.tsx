import { useMemo } from 'react';

import type { ReplayControlsProps } from '@/components/audit/replay';
import type { IGameEvent } from '@/types/gameplay';

import { ReplayControls, ReplayTimeline } from '@/components/audit/replay';
import { formatSpeed } from '@/hooks/replay';

import type { ReplayTransport } from './GameReplayPage.types';
import type { IReplayEventLine } from './replayEventLines';

import {
  formatReplayCurrentStage,
  replayCurrentStage,
} from './replayCurrentStage';
import { ReplayEventText } from './ReplayEventList';

interface IReplayFooterProps {
  readonly replay: ReplayTransport;
  readonly events: readonly IGameEvent[];
  /** Embedded replays have no page header with a separate event count. */
  readonly showEventCount?: boolean;
  /** What just happened, where no event panel is on screen. */
  readonly currentLine?: IReplayEventLine | null;
}

export function ReplayFooter({
  replay,
  events,
  showEventCount,
  currentLine,
}: IReplayFooterProps): React.ReactElement {
  return (
    <div className="bg-surface-base/85 lg:bg-surface-base border-border-theme-subtle grid shrink-0 items-center gap-1 border-t py-1 pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.25rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] backdrop-blur-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-3 lg:p-3">
      {currentLine && (
        // A fixed height keeps the map's framing still from event to event.
        <p
          data-testid="replay-current-line"
          className="text-text-theme-primary line-clamp-2 h-8 text-center text-xs leading-4 sm:col-span-2 sm:line-clamp-1 sm:h-4"
        >
          <ReplayEventText line={currentLine} />
        </p>
      )}
      <div className="min-w-0 sm:row-span-2">
        <ReplayTimeline
          progress={replay.progress}
          markers={replay.markers}
          onSeek={replay.seek}
          currentSequence={replay.currentSequence}
          keyMoments={events}
          phaseChanges={events}
        />
      </div>
      <div className="flex items-center justify-center">
        <ReplayControls {...replayControlProps(replay)} />
      </div>
      <ReplayProgress
        replay={replay}
        events={events}
        showEventCount={showEventCount}
      />
    </div>
  );
}

/**
 * Status line under the controls: the cursor's own turn and stage from the
 * displayed prefix, plus playback state. A stopped replay asks for Play only
 * while the cursor sits at the start.
 * @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
 */
function ReplayProgress({
  replay,
  events,
  showEventCount,
}: IReplayFooterProps): React.ReactElement {
  const current = useMemo(
    () => replayCurrentStage(events, replay.currentIndex),
    [events, replay.currentIndex],
  );
  const atStart = replay.currentIndex <= 0;
  return (
    <div className="text-text-theme-muted flex flex-wrap items-center justify-center gap-x-2 text-center text-xs leading-4 lg:text-sm">
      {showEventCount && (
        <span>
          Event {replay.currentIndex + 1} of {replay.totalEvents}
        </span>
      )}
      {current && (
        <span
          className="text-text-theme-primary font-medium"
          data-testid="replay-current-stage"
        >
          {formatReplayCurrentStage(current)}
        </span>
      )}
      {replay.playbackState === 'playing' && (
        <span className="text-emerald-400">
          Playing at {formatSpeed(replay.speed)}
        </span>
      )}
      {replay.playbackState === 'paused' && (
        <span className="text-amber-400">Paused</span>
      )}
      {replay.playbackState === 'stopped' && atStart && (
        <span>Press Play to start</span>
      )}
    </div>
  );
}

function replayControlProps(replay: ReplayTransport): ReplayControlsProps {
  return {
    playbackState: replay.playbackState,
    canStepBackward: replay.currentIndex > 0,
    canStepForward: replay.currentIndex < replay.totalEvents - 1,
    onPlay: replay.play,
    onPause: replay.pause,
    onStop: replay.stop,
    onGoToEnd: () => replay.jumpToIndex(replay.totalEvents - 1),
    onStepForward: replay.stepForward,
    onStepBackward: replay.stepBackward,
  };
}
