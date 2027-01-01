import React, {
  useEffect,
  useState,
  useCallback,
  createContext,
  useContext,
  useMemo,
} from 'react';
/**
 * Toast Notification Component
 *
 * Simple toast notifications with auto-dismiss for success, error, warning, and info messages.
 * Provides visual feedback for user actions and system events.
 *
 * @module components/shared/Toast
 */

import {
  BattleNotificationsContext,
  type INotification,
  useNotificationTimeout,
} from '@/components/common/BattleNotifications';
import { AppIcon } from '@/components/ui/AppIcon';
import { receiveBattleFeedback } from '@/stores/battleFeedback';
import { logger } from '@/utils/logger';

// =============================================================================
// Types
// =============================================================================

export type ToastConfig = INotification;
export type ToastVariant = INotification['variant'];

/**
 * Toast context value
 */
interface ToastContextValue {
  /** Return the id so a caller can withdraw just this notification. */
  showToast: (config: Omit<ToastConfig, 'id'>) => string;
  /** Dismiss a specific toast */
  dismissToast: (id: string) => void;
}

// =============================================================================
// Constants
// =============================================================================

/**
 * Default auto-dismiss duration in milliseconds.
 * Routine success confirmations should clear quickly; error and warning toasts
 * stay longer because they usually carry corrective information.
 */
const DEFAULT_DURATIONS: Record<ToastVariant, number> = {
  success: 1800,
  info: 3000,
  warning: 5000,
  error: 5000,
};

/**
 * Variant-specific styling
 */
const VARIANT_STYLES: Record<
  ToastVariant,
  {
    bg: string;
    border: string;
    text: string;
    icon: string;
  }
> = {
  success: {
    bg: 'bg-green-900/90',
    border: 'border-green-600',
    text: 'text-green-100',
    icon: 'text-green-400',
  },
  error: {
    bg: 'bg-red-900/90',
    border: 'border-red-600',
    text: 'text-red-100',
    icon: 'text-red-400',
  },
  warning: {
    bg: 'bg-amber-900/90',
    border: 'border-amber-600',
    text: 'text-amber-100',
    icon: 'text-amber-400',
  },
  info: {
    bg: 'bg-blue-900/90',
    border: 'border-blue-600',
    text: 'text-blue-100',
    icon: 'text-blue-400',
  },
};

/**
 * Variant icons
 */
const VARIANT_ICONS: Record<ToastVariant, React.ReactNode> = {
  success: <AppIcon name="check" />,
  error: <AppIcon name="close" />,
  warning: <AppIcon name="warning" />,
  info: <AppIcon name="info" />,
};

// =============================================================================
// Context
// =============================================================================

const ToastContext = createContext<ToastContextValue | null>(null);

/**
 * Hook to access toast functionality
 *
 * @returns Toast context with showToast and dismissToast functions
 * @throws Error if used outside of ToastProvider
 *
 * @example
 * ```tsx
 * const { showToast } = useToast();
 *
 * const handleSave = async () => {
 *   try {
 *     await saveData();
 *     showToast({ message: 'Saved successfully!', variant: 'success' });
 *   } catch (err) {
 *     showToast({ message: 'Failed to save', variant: 'error' });
 *   }
 * };
 * ```
 */
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}

// =============================================================================
// Components
// =============================================================================

/**
 * Individual toast notification
 */
function Toast({
  config,
  onDismiss,
}: {
  config: ToastConfig;
  onDismiss: (id: string) => void;
}): React.ReactElement {
  const [isExiting, setIsExiting] = useState(false);
  const styles = VARIANT_STYLES[config.variant];
  const icon = VARIANT_ICONS[config.variant];

  // Handle dismiss with exit animation
  const handleDismiss = useCallback(() => {
    setIsExiting(true);
    setTimeout(() => {
      onDismiss(config.id);
    }, 200); // Match animation duration
  }, [config.id, onDismiss]);

  useNotificationTimeout(config, handleDismiss);

  return (
    <div
      role="alert"
      aria-live="polite"
      className={`rounded-control grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 border px-4 py-3 shadow-lg sm:max-w-[400px] sm:min-w-[min(280px,100%)] ${styles.bg} ${styles.border} transform transition-all duration-200 ease-out ${isExiting ? 'translate-x-4 opacity-0' : 'translate-x-0 opacity-100'} `}
    >
      {/* Icon */}
      <div className={`flex-shrink-0 ${styles.icon}`}>{icon}</div>

      {/* Message */}
      <div
        className={`min-w-0 text-sm font-normal [overflow-wrap:anywhere] ${styles.text}`}
      >
        {config.message}
      </div>

      {/* Action button (optional) */}
      {config.action && (
        <button
          type="button"
          onClick={() => {
            config.action?.onClick();
            handleDismiss();
          }}
          className={`rounded-control col-span-2 col-start-2 row-start-2 mt-1 -mb-2 min-h-11 min-w-0 justify-self-start px-0 text-left text-sm font-normal underline underline-offset-2 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-current ${styles.text}`}
        >
          {config.action.label}
        </button>
      )}

      {/* Dismiss button: a 44px target; negative margins keep the toast's
          own size. */}
      <button
        type="button"
        onClick={handleDismiss}
        className={`rounded-control col-start-3 row-start-1 -my-2 -mr-2 flex h-11 w-11 flex-shrink-0 items-center justify-center p-0 transition-colors hover:bg-white/10 ${styles.text}`}
        aria-label="Dismiss notification"
      >
        <AppIcon name="close" size="inline" />
      </button>
    </div>
  );
}

/**
 * Toast container - renders all active toasts
 */
function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastConfig[];
  onDismiss: (id: string) => void;
}): React.ReactElement | null {
  if (toasts.length === 0) {
    return null;
  }

  // In a lobby keep the lost connection notice and its button reachable.
  return (
    <div
      className="pointer-events-none fixed top-[calc(4.25rem+env(safe-area-inset-top,0px))] right-3 left-3 z-50 flex flex-col gap-2 sm:top-[calc(4.75rem+env(safe-area-inset-top,0px))] sm:left-auto sm:w-96 [body:has(#connection-lost)_&]:top-[calc(9rem+env(safe-area-inset-top,0px))]"
      role="region"
      aria-label="Notifications"
      data-testid="toast-container"
    >
      {toasts.map((toast) => (
        <div key={toast.id} className="pointer-events-auto">
          <Toast config={toast} onDismiss={onDismiss} />
        </div>
      ))}
    </div>
  );
}

/**
 * Toast provider component
 *
 * Wrap your app with this to enable toast notifications.
 *
 * @example
 * ```tsx
 * // In _app.tsx or layout.tsx
 * <ToastProvider>
 *   <App />
 * </ToastProvider>
 *
 * // In any child component
 * const { showToast } = useToast();
 * showToast({ message: 'Hello!', variant: 'info' });
 * ```
 */
export function ToastProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const [toasts, setToasts] = useState<ToastConfig[]>([]);

  // One toast per message: a repeat replaces the visible copy in place under
  // a new id, which remounts it with a fresh timer instead of stacking.
  const showToast = useCallback((config: Omit<ToastConfig, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const next = {
      ...config,
      id,
      duration: config.duration ?? DEFAULT_DURATIONS[config.variant],
    };
    setToasts((prev) => {
      const index = prev.findIndex(
        (toast) =>
          toast.message === config.message && toast.variant === config.variant,
      );
      if (index === -1) return [...prev, next];
      return prev.map((toast, i) => (i === index ? next : toast));
    });
    return id;
  }, []);

  useEffect(() => receiveBattleFeedback(showToast, 'outside'), [showToast]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) =>
      prev.some((t) => t.id === id) ? prev.filter((t) => t.id !== id) : prev,
    );
  }, []);

  const [boards, setBoards] = useState<string[]>([]);
  const claim = useCallback((id: string) => {
    setBoards((old) => [...old, id]);
    return () => setBoards((old) => old.filter((board) => board !== id));
  }, []);
  const notices = useMemo(
    () => ({
      claim,
      current: boards.at(-1),
      pending: toasts,
      dismiss: dismissToast,
    }),
    [boards, claim, toasts, dismissToast],
  );

  const contextValue: ToastContextValue = useMemo(
    () => ({
      showToast,
      dismissToast,
    }),
    [dismissToast, showToast],
  );

  useEffect(() => {
    toastRef = contextValue;
    return () => {
      if (toastRef === contextValue) {
        toastRef = null;
      }
    };
  }, [contextValue]);

  return (
    <ToastContext.Provider value={contextValue}>
      <BattleNotificationsContext.Provider value={notices}>
        {children}
      </BattleNotificationsContext.Provider>
      {!notices.current && (
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      )}
    </ToastContext.Provider>
  );
}

// =============================================================================
// Convenience Functions
// =============================================================================

/**
 * Create a standalone toast instance for use outside React components
 * Note: This requires the ToastProvider to be mounted in the app
 */
let toastRef: ToastContextValue | null = null;

/** Returns what withdraws this toast, for one that can stop being true. */
export function toast(
  config: Omit<ToastConfig, 'id'>,
): (() => void) | undefined {
  if (toastRef) {
    const { dismissToast, showToast } = toastRef;
    const id = showToast(config);
    return () => dismissToast(id);
  } else {
    logger.warn(
      'Toast: No toast provider found. Make sure ToastProvider is mounted.',
    );
  }
}
