/**
 * ReplayControls Component
 * VCR-style playback control buttons for replaying game events.
 */

import React from 'react';

import { BattlePlayback } from '@/components/gameplay/compactBattle/BattlePlayback';
import { type PlaybackState } from '@/hooks/replay';

// =============================================================================
// Types
// =============================================================================

export interface ReplayControlsProps {
  /** Current playback state */
  playbackState: PlaybackState;
  /** Play handler */
  onPlay: () => void;
  /** Pause handler */
  onPause: () => void;
  /** Stop/reset handler */
  onStop: () => void;
  /** Skip to the final event handler */
  onGoToEnd: () => void;
  /** Step forward handler */
  onStepForward: () => void;
  /** Step backward handler */
  onStepBackward: () => void;
  /** Whether stepping forward is possible */
  canStepForward: boolean;
  /** Whether stepping backward is possible */
  canStepBackward: boolean;
}

// =============================================================================
// Component
// =============================================================================

export function ReplayControls({
  playbackState,
  onPlay,
  onPause,
  onStop,
  onGoToEnd,
  onStepForward,
  onStepBackward,
  canStepForward,
  canStepBackward,
}: ReplayControlsProps): React.ReactElement {
  const isPlaying = playbackState === 'playing';
  const atStoppedStart = playbackState === 'stopped' && !canStepBackward;

  return (
    <BattlePlayback
      testId="replay-controls"
      playing={isPlaying}
      start={{
        label: 'Go to Start (Home)',
        run: onStop,
        disabled: atStoppedStart,
        id: 'replay-btn-skip-back',
      }}
      previous={{
        label: 'Step Backward (Left Arrow)',
        run: onStepBackward,
        disabled: !canStepBackward,
        id: 'replay-btn-step-back',
      }}
      toggle={{
        label: isPlaying ? 'Pause (Space)' : 'Play (Space)',
        run: isPlaying ? onPause : onPlay,
        id: 'replay-btn-play-pause',
      }}
      stop={{
        label: 'Stop',
        run: onStop,
        disabled: atStoppedStart,
        id: 'replay-btn-stop',
      }}
      next={{
        label: 'Step Forward (Right Arrow)',
        run: onStepForward,
        disabled: !canStepForward,
        id: 'replay-btn-step-forward',
      }}
      end={{
        label: 'Go to End (End)',
        run: onGoToEnd,
        disabled: !canStepForward,
        id: 'replay-btn-skip-forward',
      }}
    />
  );
}
