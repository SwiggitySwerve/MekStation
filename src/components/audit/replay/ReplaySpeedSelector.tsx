/**
 * ReplaySpeedSelector Component
 * Speed selection control for replay playback.
 */

import React, { useState, useRef, useCallback, useEffect } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  type PlaybackSpeed,
  PLAYBACK_SPEEDS,
  formatSpeed,
  getNextSpeed,
  getPrevSpeed,
} from '@/hooks/replay';

// =============================================================================
// Types
// =============================================================================

export interface ReplaySpeedSelectorProps {
  /** Current playback speed */
  speed: PlaybackSpeed;
  /** Speed change handler */
  onSpeedChange: (speed: PlaybackSpeed) => void;
  /** Optional additional class names */
  className?: string;
  /**
   * Where the speed menu opens. `up` (default) suits bottom transport bars;
   * use `down` when the selector sits at the top edge of the page.
   */
  menuDirection?: 'up' | 'down';
  /** Hide the gauge and chevron below the `sm` breakpoint to save width. */
  compact?: boolean;
}

// =============================================================================
// Speed Display Config
// =============================================================================

const SPEED_COLORS: Record<PlaybackSpeed, string> = {
  0.25: 'text-cyan-400',
  0.5: 'text-cyan-400',
  1: 'text-text-theme-primary',
  2: 'text-amber-400',
  4: 'text-orange-400',
  8: 'text-rose-400',
};

// =============================================================================
// Component
// =============================================================================

export function ReplaySpeedSelector({
  speed,
  onSpeedChange,
  className = '',
  menuDirection = 'up',
  compact = false,
}: ReplaySpeedSelectorProps): React.ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const decorationClass = compact ? 'hidden sm:inline-flex' : 'inline-flex';
  const menuPositionClass =
    menuDirection === 'down'
      ? 'slide-in-from-top-2 top-full right-0 mt-1 max-h-[calc(100dvh-4rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain'
      : 'slide-in-from-bottom-2 bottom-full left-0 mb-2';

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Handle keyboard navigation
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

  // Handle speed selection
  const handleSelectSpeed = useCallback(
    (newSpeed: PlaybackSpeed) => {
      onSpeedChange(newSpeed);
      setIsOpen(false);
      buttonRef.current?.focus();
    },
    [onSpeedChange],
  );

  // Toggle dropdown
  const handleToggle = useCallback(() => {
    setIsOpen((prev) => !prev);
  }, []);

  return (
    <div className={`relative ${className}`}>
      {/* Trigger Button */}
      <button
        ref={buttonRef}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className={`bg-surface-raised/60 border-edge-press hover:bg-surface-raised hover:border-border-theme-strong touch-target rounded-control flex items-center justify-center border py-2 ${compact ? 'gap-1 px-2 sm:gap-2 sm:px-3' : 'gap-2 px-3'} transition-all duration-150 ${isOpen ? 'ring-accent/30 border-edge-press ring-2' : ''} `}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`Playback Speed: ${formatSpeed(speed)}`}
        title="Playback Speed (+/- to adjust)"
      >
        <span className={decorationClass} aria-hidden="true">
          <AppIcon name="speed" size="inline" />
        </span>
        <span
          className={`font-mono text-sm font-semibold ${SPEED_COLORS[speed]}`}
        >
          {formatSpeed(speed)}
        </span>
        <span className={decorationClass} aria-hidden="true">
          <AppIcon name="chevron-down" size="inline" />
        </span>
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div
          ref={dropdownRef}
          className={`bg-surface-raised/95 border-edge-box animate-in fade-in absolute z-50 min-w-[120px] ${menuPositionClass} rounded-control border py-1 shadow-xl backdrop-blur-md duration-150`}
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
