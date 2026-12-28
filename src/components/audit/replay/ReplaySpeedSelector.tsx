import React, { useState, useRef, useCallback } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { useCloseOnOutsideMouseDown } from '@/hooks/audit/useCloseOnOutsideMouseDown';
import {
  type PlaybackSpeed,
  PLAYBACK_SPEEDS,
  formatSpeed,
  getNextSpeed,
  getPrevSpeed,
} from '@/hooks/replay';

export interface ReplaySpeedSelectorProps {
  /** Current playback speed */
  speed: PlaybackSpeed;
  /** Speed change handler */
  onSpeedChange: (speed: PlaybackSpeed) => void;
}

const SPEED_COLORS: Record<PlaybackSpeed, string> = {
  0.25: 'text-cyan-400',
  0.5: 'text-cyan-400',
  1: 'text-text-theme-primary',
  2: 'text-amber-400',
  4: 'text-orange-400',
  8: 'text-rose-400',
};

export function ReplaySpeedSelector({
  speed,
  onSpeedChange,
}: ReplaySpeedSelectorProps): React.ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useCloseOnOutsideMouseDown(isOpen, setIsOpen, dropdownRef, buttonRef);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        buttonRef.current?.focus();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        onSpeedChange(
          e.key === 'ArrowUp' ? getPrevSpeed(speed) : getNextSpeed(speed),
        );
      }
    },
    [speed, onSpeedChange],
  );

  const handleSelectSpeed = useCallback(
    (newSpeed: PlaybackSpeed) => {
      onSpeedChange(newSpeed);
      setIsOpen(false);
      buttonRef.current?.focus();
    },
    [onSpeedChange],
  );

  const handleToggle = useCallback(() => {
    setIsOpen((prev) => !prev);
  }, []);

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className={`bg-surface-raised/60 border-edge-press hover:bg-surface-raised hover:border-border-theme-strong touch-target rounded-control flex items-center justify-center gap-1 border px-2 py-2 transition-all duration-150 sm:gap-2 sm:px-3 ${isOpen ? 'ring-accent/30 border-edge-press ring-2' : ''} `}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`Playback Speed: ${formatSpeed(speed)}`}
        title="Playback Speed (+/- to adjust)"
      >
        <span className="hidden sm:inline-flex" aria-hidden="true">
          <AppIcon name="speed" size="inline" />
        </span>
        <span
          className={`font-mono text-sm font-semibold ${SPEED_COLORS[speed]}`}
        >
          {formatSpeed(speed)}
        </span>
        <span className="hidden sm:inline-flex" aria-hidden="true">
          <AppIcon name="chevron-down" size="inline" />
        </span>
      </button>

      {isOpen && (
        <div
          ref={dropdownRef}
          className="bg-surface-raised/95 border-edge-box animate-in fade-in slide-in-from-top-2 rounded-control absolute top-full right-0 z-50 mt-1 max-h-[calc(100dvh-4rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] min-w-[120px] overflow-y-auto overscroll-contain border py-1 shadow-xl backdrop-blur-md duration-150"
          role="listbox"
          aria-label="Select Playback Speed"
        >
          {PLAYBACK_SPEEDS.map((speedOption) => {
            const isSelected = speedOption === speed;

            return (
              <button
                key={speedOption}
                onClick={() => handleSelectSpeed(speedOption)}
                className={`flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 font-mono text-sm transition-colors duration-100 ${
                  isSelected
                    ? 'bg-accent/20 text-text-theme-primary'
                    : 'text-text-theme-secondary hover:bg-surface-base/60 hover:text-text-theme-primary'
                } `}
                role="option"
                aria-selected={isSelected}
              >
                <span className={SPEED_COLORS[speedOption]}>
                  {formatSpeed(speedOption)}
                </span>
                {isSelected && (
                  <span className="text-accent">
                    <AppIcon name="check" size="inline" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
