/**
 * ViewModeToggle Component
 * Three-button toggle for switching between list, table, and grid views.
 * Inspired by COMP/CON's view mode switcher.
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { CONTROL_SQUARE } from './controlSize';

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
  label: string;
}

function ViewModeButton({
  mode,
  currentMode,
  onClick,
  icon,
  label,
}: ViewModeButtonProps): React.ReactElement {
  const isActive = mode === currentMode;

  return (
    <button
      onClick={onClick}
      aria-label={`Switch to ${label} view`}
      aria-pressed={isActive}
      className={`rounded-control flex ${CONTROL_SQUARE} items-center justify-center p-0 transition-colors ${
        isActive
          ? 'bg-accent/15 text-accent border-accent border'
          : 'text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised/50 border border-transparent'
      } `}
    >
      {icon}
    </button>
  );
}

export function ViewModeToggle({
  mode,
  onChange,
  className = '',
}: ViewModeToggleProps): React.ReactElement {
  return (
    <div
      className={`ring-edge-press rounded-control inline-flex items-center ring-1 ring-inset ${className}`}
      role="group"
      aria-label="View mode selection"
    >
      <ViewModeButton
        mode="list"
        currentMode={mode}
        onClick={() => onChange('list')}
        icon={<AppIcon name="list" />}
        label="list"
      />
      <ViewModeButton
        mode="table"
        currentMode={mode}
        onClick={() => onChange('table')}
        icon={<AppIcon name="table" />}
        label="table"
      />
      <ViewModeButton
        mode="grid"
        currentMode={mode}
        onClick={() => onChange('grid')}
        icon={<AppIcon name="category" />}
        label="grid"
      />
    </div>
  );
}
