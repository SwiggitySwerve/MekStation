/**
 * ViewModeToggle Component
 * Three-button toggle for switching between list, table, and grid views.
 * Inspired by COMP/CON's view mode switcher.
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

export type ViewMode = 'list' | 'table' | 'grid';

interface ViewModeToggleProps {
  /** Current view mode */
  mode: ViewMode;
  /** Callback when view mode changes */
  onChange: (mode: ViewMode) => void;
  /** Optional className for the container */
  className?: string;
}

interface ViewModeButtonProps {
  mode: ViewMode;
  currentMode: ViewMode;
  onClick: () => void;
  icon: React.ReactNode;
}

function ViewModeButton({
  mode,
  currentMode,
  onClick,
  icon,
}: ViewModeButtonProps): React.ReactElement {
  const isActive = mode === currentMode;

  return (
    <button
      onClick={onClick}
      aria-label={`Switch to ${mode} view`}
      aria-pressed={isActive}
      className={`flex items-center justify-center rounded p-2 transition-all duration-150 pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${
        isActive
          ? 'bg-accent/20 text-accent border-accent/30 border'
          : 'text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised/50 border border-transparent'
      } `}
    >
      {icon}
    </button>
  );
}

const VIEW_MODES = [
  ['list', 'list'],
  ['table', 'table'],
  ['grid', 'category'],
] as const;

export function ViewModeToggle({
  mode,
  onChange,
  className = '',
}: ViewModeToggleProps): React.ReactElement {
  return (
    <div
      className={`bg-surface-base/50 border-border-theme-subtle/50 inline-flex items-center gap-1 rounded-lg border p-1 ${className}`}
      role="group"
      aria-label="View mode selection"
    >
      {VIEW_MODES.map(([view, icon]) => (
        <ViewModeButton
          key={view}
          mode={view}
          currentMode={mode}
          onClick={() => onChange(view)}
          icon={<AppIcon name={icon} />}
        />
      ))}
    </div>
  );
}
