import { PLAYBACK_SPEEDS } from '@/hooks/replay';

import type { ReplayProjection } from './GameReplayPage.types';

import { useReplayKeyboardShortcuts } from './ReplayKeyboardHandler';

export function useReplayKeyboardBindings({
  replay,
  enabled,
}: {
  readonly replay: ReplayProjection;
  readonly enabled: boolean;
}): void {
  useReplayKeyboardShortcuts({
    onPlay: replay.play,
    onPause: replay.pause,
    onStepForward: replay.stepForward,
    onStepBackward: replay.stepBackward,
    onSpeedUp: () => changeSpeed(replay, 1),
    onSpeedDown: () => changeSpeed(replay, -1),
    onGoToStart: replay.stop,
    onGoToEnd: () => jumpToReplayEnd(replay),
    playbackState: replay.playbackState,
    enabled,
  });
}

function jumpToReplayEnd(replay: ReplayProjection): void {
  if (replay.totalEvents > 0) {
    replay.jumpToIndex(replay.totalEvents - 1);
  }
}

function changeSpeed(replay: ReplayProjection, delta: 1 | -1): void {
  const currentIdx = PLAYBACK_SPEEDS.indexOf(replay.speed);
  const nextIdx = currentIdx + delta;
  if (nextIdx >= 0 && nextIdx < PLAYBACK_SPEEDS.length) {
    replay.setSpeed(PLAYBACK_SPEEDS[nextIdx]);
  }
}
