/**
 * Replay Keyboard Shortcuts
 * The keyboard hook of the replay player and the help list of its keys.
 */

import { useEffect, useCallback } from 'react';

import { isInteractiveControl } from '@/components/gameplay/help/tacticalShortcuts';
import { type PlaybackState } from '@/hooks/replay';

export interface ReplayKeyboardHandlerProps {
  onPlay: () => void;
  onPause: () => void;
  onStepForward: () => void;
  onStepBackward: () => void;
  onSpeedUp: () => void;
  onSpeedDown: () => void;
  onGoToStart: () => void;
  onGoToEnd: () => void;
  playbackState: PlaybackState;
  /** Whether keyboard shortcuts are enabled (default: true) */
  enabled?: boolean;
}

const SHORTCUTS: Record<string, readonly string[]> = {
  PLAY_PAUSE: ['Space', ' '],
  STEP_BACKWARD: ['ArrowLeft'],
  STEP_FORWARD: ['ArrowRight'],
  GO_TO_START: ['Home'],
  GO_TO_END: ['End'],
  SPEED_UP: ['Equal', '+', '='],
  SPEED_DOWN: ['Minus', '-', '_'],
};

export function useReplayKeyboardShortcuts({
  onPlay,
  onPause,
  onStepForward,
  onStepBackward,
  onSpeedUp,
  onSpeedDown,
  onGoToStart,
  onGoToEnd,
  playbackState,
  enabled = true,
}: ReplayKeyboardHandlerProps): void {
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      // Let the focused control own its keys, including a native Space click.
      // Ctrl, Meta and Alt combinations belong to the browser.
      const { target } = event;
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.defaultPrevented ||
        event.isComposing ||
        isInteractiveControl(target) ||
        (target instanceof HTMLElement && target.isContentEditable) ||
        (target instanceof Element &&
          target.closest('[role="slider"], [role="listbox"]'))
      )
        return;

      const key = event.key;
      const code = event.code;

      if (
        SHORTCUTS.PLAY_PAUSE.includes(key) ||
        SHORTCUTS.PLAY_PAUSE.includes(code)
      ) {
        event.preventDefault();
        if (playbackState === 'playing') {
          onPause();
        } else {
          onPlay();
        }
        return;
      }

      if (
        SHORTCUTS.STEP_BACKWARD.includes(key) ||
        SHORTCUTS.STEP_BACKWARD.includes(code)
      ) {
        event.preventDefault();
        onStepBackward();
        return;
      }

      if (
        SHORTCUTS.STEP_FORWARD.includes(key) ||
        SHORTCUTS.STEP_FORWARD.includes(code)
      ) {
        event.preventDefault();
        onStepForward();
        return;
      }

      if (
        SHORTCUTS.GO_TO_START.includes(key) ||
        SHORTCUTS.GO_TO_START.includes(code)
      ) {
        event.preventDefault();
        onGoToStart();
        return;
      }

      if (
        SHORTCUTS.GO_TO_END.includes(key) ||
        SHORTCUTS.GO_TO_END.includes(code)
      ) {
        event.preventDefault();
        onGoToEnd();
        return;
      }

      if (
        SHORTCUTS.SPEED_UP.includes(key) ||
        SHORTCUTS.SPEED_UP.includes(code)
      ) {
        event.preventDefault();
        onSpeedUp();
        return;
      }

      if (
        SHORTCUTS.SPEED_DOWN.includes(key) ||
        SHORTCUTS.SPEED_DOWN.includes(code)
      ) {
        event.preventDefault();
        onSpeedDown();
        return;
      }
    },
    [
      playbackState,
      onPlay,
      onPause,
      onStepForward,
      onStepBackward,
      onSpeedUp,
      onSpeedDown,
      onGoToStart,
      onGoToEnd,
    ],
  );

  useEffect(() => {
    if (!enabled) return;

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled, handleKeyDown]);
}

export interface KeyboardShortcut {
  key: string;
  description: string;
}

export const KEYBOARD_SHORTCUTS: KeyboardShortcut[] = [
  { key: 'Space', description: 'Play / Pause' },
  { key: '←', description: 'Step Backward' },
  { key: '→', description: 'Step Forward' },
  { key: 'Home', description: 'Go to Start' },
  { key: 'End', description: 'Go to End' },
  { key: '+', description: 'Speed Up' },
  { key: '-', description: 'Slow Down' },
];

export function KeyboardShortcutsHelp({
  className = '',
}: {
  className?: string;
}): React.ReactElement {
  return (
    <div className={`text-text-theme-muted text-xs ${className}`}>
      <div
        id="keyboard-shortcuts-title"
        className="text-text-theme-secondary mb-2 font-medium"
      >
        Keyboard Shortcuts
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1">
        {KEYBOARD_SHORTCUTS.map(({ key, description }) => (
          <div key={key} className="flex items-center gap-2">
            <kbd className="bg-surface-raised/50 border-border-theme-subtle min-w-[24px] rounded border px-1.5 py-0.5 text-center font-mono text-[10px]">
              {key}
            </kbd>
            <span>{description}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
