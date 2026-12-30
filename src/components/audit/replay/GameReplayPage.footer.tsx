import { useMemo } from 'react';

import type { ReplayControlsProps } from '@/components/audit/replay';
import type { IReplayEventLine } from '@/components/gameplay/battleLog/replayEventLines';
import type { IGameEvent } from '@/types/gameplay';

import { ReplayControls, ReplayTimeline } from '@/components/audit/replay';
import { BattleWindow } from '@/components/gameplay/compactBattle/BattleWindow';
import { formatSpeed } from '@/hooks/replay';

import type { ReplayTransport } from './GameReplayPage.types';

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
    <BattleWindow
      at="playback"
      className="grid shrink-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-x-2 pr-[max(0.5rem,env(safe-area-inset-right))] pb-[env(safe-area-inset-bottom)] pl-[max(0.5rem,env(safe-area-inset-left))] sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]"
    >
      <div className="min-w-0 text-xs leading-4">
        <ReplayProgress
          replay={replay}
          events={events}
          showEventCount={showEventCount}
        />
        {currentLine && (
          <p
            data-testid="replay-current-line"
            className="text-text-theme-secondary truncate"
            title={currentLine.text}
          >
            <ReplayEventText line={currentLine} />
          </p>
        )}
      </div>
      <div className="min-w-0">
        <ReplayTimeline
          progress={replay.progress}
          markers={replay.markers}
          onSeek={replay.seek}
          currentSequence={replay.currentSequence}
          events={events}
        />
      </div>
      <div className="col-span-full flex items-center justify-center sm:col-span-1">
        <ReplayControls {...replayControlProps(replay)} />
      </div>
    </BattleWindow>
  );
}

/**
 * Status line above the controls: the cursor's own turn and stage from the
 * displayed prefix, plus playback state. A stopped replay asks for Play only
 * while the cursor sits at the start.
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
    <div className="text-text-theme-muted flex flex-col text-xs leading-4 lg:text-sm">
      {showEventCount && (
        <span>
          Event {replay.currentIndex + 1} of {replay.totalEvents}
        </span>
      )}
      {current && (
        <span
          className="text-text-theme-primary truncate font-normal"
          data-testid="replay-current-stage"
        >
          {formatReplayCurrentStage(current)}
        </span>
      )}
      <span className="sr-only">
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
      </span>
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
