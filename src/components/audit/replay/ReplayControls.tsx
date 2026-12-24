/**
 * ReplayControls Component
 * VCR-style playback control buttons for replaying game events.
 */

import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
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
  /** Optional additional class names */
  className?: string;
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
  className = '',
}: ReplayControlsProps): React.ReactElement {
  const isPlaying = playbackState === 'playing';
  const atStoppedStart = playbackState === 'stopped' && !canStepBackward;

  return (
    <div
      className={`flex items-center gap-1 ${className}`}
      data-testid="replay-controls"
    >
      {/* Go to Start */}
      <Button
        variant="ghost"
        size="sm"
        onClick={onStop}
        disabled={atStoppedStart}
        title="Go to start (Home)"
        className="touch-target"
        data-testid="replay-btn-skip-back"
      >
        <AppIcon name="skip-back" size="inline" />
      </Button>

      {/* Step Backward */}
      <Button
        variant="ghost"
        size="sm"
        onClick={onStepBackward}
        disabled={!canStepBackward}
        title="Step backward (Left Arrow)"
        className="touch-target"
        data-testid="replay-btn-step-back"
      >
        <AppIcon name="step-back" size="inline" />
      </Button>

      {/* Play/Pause - Primary Action */}
      <Button
        variant="primary"
        size="md"
        onClick={isPlaying ? onPause : onPlay}
        title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
        className="min-h-11 min-w-[56px]"
        data-testid="replay-btn-play-pause"
      >
        {isPlaying ? <AppIcon name="pause" /> : <AppIcon name="play" />}
      </Button>

      {/* Stop */}
      <Button
        variant="ghost"
        size="sm"
        onClick={onStop}
        disabled={atStoppedStart}
        title="Stop"
        className="touch-target"
        data-testid="replay-btn-stop"
      >
        <AppIcon name="stop" size="inline" />
      </Button>

      {/* Step Forward */}
      <Button
        variant="ghost"
        size="sm"
        onClick={onStepForward}
        disabled={!canStepForward}
        title="Step forward (Right Arrow)"
        className="touch-target"
        data-testid="replay-btn-step-forward"
      >
        <AppIcon name="step-forward" size="inline" />
      </Button>

      {/* Go to End */}
      <Button
        variant="ghost"
        size="sm"
        onClick={onGoToEnd}
        disabled={!canStepForward}
        title="Go to end (End)"
        className="touch-target"
        data-testid="replay-btn-skip-forward"
      >
        <AppIcon name="skip-forward" size="inline" />
      </Button>
    </div>
  );
}
