/**
 * Action Sheet Component
 *
 * Mobile-optimized slide-up action menu from the bottom of the screen.
 * Provides a list of contextual actions with optional danger styling
 * for destructive operations.
 */

import React, { useEffect, useCallback, useRef } from 'react';

// =============================================================================
// Types
// =============================================================================

export interface ActionSheetItem {
  /** Unique identifier for the action */
  id: string;
  /** Display label for the action */
  label: string;
  /** Optional icon (emoji or component) */
  icon?: React.ReactNode;
  /** Whether this is a destructive action (styled in red) */
  danger?: boolean;
  /** Whether the action is disabled */
  disabled?: boolean;
  /** Callback when action is selected */
  onSelect: () => void;
}

interface ActionSheetProps {
  /** Whether the action sheet is visible */
  isOpen: boolean;
  /** Callback when the sheet should close */
  onClose: () => void;
  /** Title displayed at the top of the sheet */
  title?: string;
  /** Optional subtitle or description */
  subtitle?: string;
  /** Action items to display */
  actions: ActionSheetItem[];
  /** Whether to show a cancel button (default: true) */
  showCancel?: boolean;
  /** Custom cancel button label */
  cancelLabel?: string;
}

// =============================================================================
// Constants
// =============================================================================

/** Animation duration in milliseconds */
const ANIMATION_DURATION = 200;

function useActionSheetVisibility(isOpen: boolean): {
  readonly isAnimating: boolean;
  readonly isVisible: boolean;
} {
  const [isAnimating, setIsAnimating] = React.useState(false);
  const [isVisible, setIsVisible] = React.useState(false);

  useEffect(() => {
    if (isOpen) {
      setIsVisible(true);
      requestAnimationFrame(() => {
        setIsAnimating(true);
      });
    } else if (isVisible) {
      setIsAnimating(false);
      const timer = setTimeout(() => {
        setIsVisible(false);
      }, ANIMATION_DURATION);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isOpen, isVisible]);

  return { isAnimating, isVisible };
}

function useEscapeToClose(isOpen: boolean, onClose: () => void): void {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);
}

function useLockedBodyScroll(isOpen: boolean): void {
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);
}

function ActionSheetHeader({
  title,
  subtitle,
}: {
  readonly title?: string;
  readonly subtitle?: string;
}): React.ReactElement | null {
  if (!title && !subtitle) return null;

  return (
    <div className="border-border-theme border-b px-4 py-3 text-center">
      {title && (
        <h2 className="text-text-theme-primary text-base font-semibold">
          {title}
        </h2>
      )}
      {subtitle && (
        <p className="text-text-theme-secondary mt-0.5 text-sm">{subtitle}</p>
      )}
    </div>
  );
}

function ActionSheetActionButton({
  action,
  index,
  onSelect,
}: {
  readonly action: ActionSheetItem;
  readonly index: number;
  readonly onSelect: (action: ActionSheetItem) => void;
}): React.ReactElement {
  return (
    <button
      key={action.id}
      onClick={() => onSelect(action)}
      disabled={action.disabled}
      className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-3 text-left transition-colors ${action.disabled ? 'cursor-not-allowed opacity-50' : 'active:bg-surface-raised'} ${action.danger ? 'text-red-400' : 'text-text-theme-primary'} ${index > 0 ? 'border-border-theme/50 border-t' : ''} `}
    >
      {action.icon && (
        <span className="w-6 flex-shrink-0 text-center">{action.icon}</span>
      )}
      <span className="flex-1 text-base">{action.label}</span>
    </button>
  );
}

function ActionSheetActions({
  actions,
  onSelect,
}: {
  readonly actions: readonly ActionSheetItem[];
  readonly onSelect: (action: ActionSheetItem) => void;
}): React.ReactElement {
  return (
    <div className="py-2">
      {actions.map((action, index) => (
        <ActionSheetActionButton
          key={action.id}
          action={action}
          index={index}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

function CancelAction({
  showCancel,
  cancelLabel,
  onClose,
}: {
  readonly showCancel: boolean;
  readonly cancelLabel: string;
  readonly onClose: () => void;
}): React.ReactElement | null {
  if (!showCancel) return null;

  return (
    <>
      <div className="bg-surface-deep/50 h-2" />
      <button
        onClick={onClose}
        className="text-text-theme-primary bg-surface-base active:bg-surface-raised min-h-[48px] w-full px-4 py-3 text-center text-base font-medium transition-colors"
      >
        {cancelLabel}
      </button>
    </>
  );
}

// =============================================================================
// Main Component
// =============================================================================

/**
 * Action Sheet - Mobile-optimized contextual action menu
 *
 * Slides up from the bottom with a backdrop that dismisses on tap.
 * Supports multiple action items with optional danger styling.
 *
 * @example
 * ```tsx
 * <ActionSheet
 *   isOpen={showActions}
 *   onClose={() => setShowActions(false)}
 *   title="Equipment Actions"
 *   actions={[
 *     { id: 'assign', label: 'Assign to Location', onSelect: handleAssign },
 *     { id: 'remove', label: 'Remove', danger: true, onSelect: handleRemove },
 *   ]}
 * />
 * ```
 */
export function ActionSheet({
  isOpen,
  onClose,
  title,
  subtitle,
  actions,
  showCancel = true,
  cancelLabel = 'Cancel',
}: ActionSheetProps): React.ReactElement | null {
  const sheetRef = useRef<HTMLDivElement>(null);
  const { isAnimating, isVisible } = useActionSheetVisibility(isOpen);
  useEscapeToClose(isOpen, onClose);
  useLockedBodyScroll(isOpen);

  // Handle backdrop click
  const handleBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) {
        onClose();
      }
    },
    [onClose],
  );

  // Handle action selection
  const handleActionSelect = useCallback(
    (action: ActionSheetItem) => {
      if (action.disabled) return;
      action.onSelect();
      onClose();
    },
    [onClose],
  );

  if (!isVisible) {
    return null;
  }

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center transition-opacity duration-200 ${isAnimating ? 'bg-black/50' : 'bg-transparent'} `}
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Action sheet'}
    >
      {/* Action Sheet Container */}
      <div
        ref={sheetRef}
        className={`bg-surface-base w-full max-w-lg transform rounded-t-2xl transition-transform duration-200 ease-out ${isAnimating ? 'translate-y-0' : 'translate-y-full'} `}
        style={{
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        <ActionSheetHeader title={title} subtitle={subtitle} />
        <ActionSheetActions actions={actions} onSelect={handleActionSelect} />
        <CancelAction
          showCancel={showCancel}
          cancelLabel={cancelLabel}
          onClose={onClose}
        />
      </div>
    </div>
  );
}

export default ActionSheet;
