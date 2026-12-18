/**
 * Action Bar Component
 * Phase-specific action buttons for the gameplay view.
 *
 * @spec openspec/changes/add-gameplay-ui/specs/gameplay-ui/spec.md
 * @spec openspec/specs/camera-controls/spec.md
 */

import React, { useCallback } from 'react';

import { GamePhase, getPhaseActions, IPhaseAction } from '@/types/gameplay';

import {
  isAnyDialogOpen,
  isInteractiveControl,
  isShortcutOwnedElsewhere,
} from './help/tacticalShortcuts';

// =============================================================================
// Types
// =============================================================================

export interface ActionBarProps {
  /** Current game phase */
  phase: GamePhase;
  /** Can the player undo the last action? */
  canUndo: boolean;
  /** Is player currently able to act? */
  canAct: boolean;
  /** GameplayLayout routes Enter through the visible, gated phase button. */
  enterOwnedByRail?: boolean;
  /** Callback when an action is triggered */
  onAction: (actionId: string) => void;
  /** Optional additional info to display */
  infoText?: string;
  /**
   * Optional content rendered in the top-right of the bar (e.g. the
   * always-visible Concede button). Kept as an opaque slot so the
   * action bar does not need to know about session/router internals.
   *
   * @spec openspec/changes/add-victory-and-post-battle-summary
   */
  trailingActions?: React.ReactNode;
  /** Optional className for styling */
  className?: string;
}

// =============================================================================
// Sub-Components
// =============================================================================

interface ActionButtonProps {
  action: IPhaseAction;
  onClick: () => void;
  disabled: boolean;
}

function ActionButton({
  action,
  onClick,
  disabled,
}: ActionButtonProps): React.ReactElement {
  const baseClasses =
    'px-4 py-2 min-h-[44px] rounded font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2';

  const primaryClasses = action.primary
    ? 'bg-accent hover:bg-accent-hover text-on-accent focus:ring-accent'
    : 'bg-surface-raised hover:bg-surface-deep text-text-theme-primary focus:ring-border-theme';

  const disabledClasses =
    disabled || !action.enabled
      ? 'opacity-50 cursor-not-allowed'
      : 'cursor-pointer';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || !action.enabled}
      className={`${baseClasses} ${primaryClasses} ${disabledClasses}`}
      title={
        action.tooltip ||
        (action.shortcut
          ? `${action.label} (${action.shortcut})`
          : action.label)
      }
      data-testid={`action-btn-${action.id}`}
    >
      {action.label}
      {action.shortcut && (
        <span className="ml-2 text-xs opacity-75">({action.shortcut})</span>
      )}
    </button>
  );
}

// =============================================================================
// Component
// =============================================================================

/**
 * Action bar with phase-appropriate controls.
 */
export function ActionBar({
  phase,
  canUndo,
  canAct,
  enterOwnedByRail = false,
  onAction,
  infoText,
  trailingActions,
  className = '',
}: ActionBarProps): React.ReactElement {
  const actions = getPhaseActions(phase, canUndo);

  const handleAction = useCallback(
    (actionId: string) => {
      if (canAct) {
        onAction(actionId);
      }
    },
    [canAct, onAction],
  );

  // Handle keyboard shortcuts
  React.useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        !canAct ||
        (enterOwnedByRail && event.key === 'Enter') ||
        isShortcutOwnedElsewhere(event) ||
        event.repeat ||
        // Focused summaries, radios, tabs and menus answer Enter natively.
        isInteractiveControl(event.target) ||
        isAnyDialogOpen()
      )
        return;

      // Find matching action by shortcut
      for (const action of actions) {
        if (!action.enabled || !action.shortcut) continue;

        const shortcut = action.shortcut.toLowerCase();
        const key = event.key.toLowerCase();

        // Handle Ctrl+key shortcuts
        if (shortcut.startsWith('ctrl+')) {
          const shortcutKey = shortcut.replace('ctrl+', '');
          if (event.ctrlKey && key === shortcutKey) {
            event.preventDefault();
            onAction(action.id);
            return;
          }
        }
        // Handle Enter
        else if (shortcut === 'enter' && key === 'enter') {
          event.preventDefault();
          onAction(action.id);
          return;
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [actions, canAct, enterOwnedByRail, onAction]);

  return (
    <div
      className={`bg-surface-base border-border-theme flex items-center justify-between border-t px-4 py-3 ${className}`}
      role="toolbar"
      aria-label="Game actions"
      data-testid="action-bar"
    >
      <div className="flex items-center gap-2">
        {actions.map((action) => (
          <ActionButton
            key={action.id}
            action={action}
            onClick={() => handleAction(action.id)}
            disabled={!canAct}
          />
        ))}
      </div>
      <div className="flex items-center gap-3">
        {infoText && (
          <div className="text-text-theme-secondary text-sm">{infoText}</div>
        )}
        {/* Trailing slot — used by GameplayLayout to mount the always-visible
            Concede button (and any future high-priority controls) without
            forcing a new prop-cascade through every action-bar consumer. */}
        {trailingActions && (
          <div
            className="flex items-center gap-2"
            data-testid="action-bar-trailing"
          >
            {trailingActions}
          </div>
        )}
      </div>
    </div>
  );
}

export default ActionBar;
