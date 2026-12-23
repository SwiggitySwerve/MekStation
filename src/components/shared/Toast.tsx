/**
 * Toast Notification Component
 *
 * Simple toast notifications with auto-dismiss for success, error, warning, and info messages.
 * Provides visual feedback for user actions and system events.
 *
 * @module components/shared/Toast
 * @spec openspec/specs/toast-notifications/spec.md
 */

import React, {
  useEffect,
  useState,
  useCallback,
  createContext,
  useContext,
  useMemo,
} from 'react';

import { SvgIcon } from '@/components/ui/SvgIcon';
import { logger } from '@/utils/logger';

// =============================================================================
// Types
// =============================================================================

/**
 * Toast notification variant
 */
export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

/**
 * Toast notification configuration
 */
export interface ToastConfig {
  /** Unique identifier */
  id: string;
  /** Toast message */
  message: string;
  /** Toast variant/type */
  variant: ToastVariant;
  /** Auto-dismiss duration in ms (default: 3000) */
  duration?: number;
  /** Optional action button */
  action?: {
    label: string;
    onClick: () => void;
  };
}

/**
 * Toast context value
 */
interface ToastContextValue {
  /** Return the id so a caller can withdraw just this notification. */
  showToast: (config: Omit<ToastConfig, 'id'>) => string;
  /** Dismiss a specific toast */
  dismissToast: (id: string) => void;
  /** Dismiss all toasts */
  dismissAll: () => void;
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

function getToastDuration(config: ToastConfig): number {
  return config.duration ?? DEFAULT_DURATIONS[config.variant];
}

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
  success: (
    <SvgIcon
      size="control"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M5 13l4 4L19 7"
      />
    </SvgIcon>
  ),
  error: (
    <SvgIcon
      size="control"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M6 18L18 6M6 6l12 12"
      />
    </SvgIcon>
  ),
  warning: (
    <SvgIcon
      size="control"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
      />
    </SvgIcon>
  ),
  info: (
    <SvgIcon
      size="control"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </SvgIcon>
  ),
};

// =============================================================================
// Context
// =============================================================================

const ToastContext = createContext<ToastContextValue | null>(null);

/**
 * Hook to access toast functionality
 *
 * @returns Toast context with showToast, dismissToast, dismissAll functions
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

  // Auto-dismiss timer
  useEffect(() => {
    const duration = getToastDuration(config);
    if (duration > 0) {
      const timer = setTimeout(() => {
        handleDismiss();
      }, duration);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [config, handleDismiss]);

  return (
    <div
      role="alert"
      aria-live="polite"
      className={`grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 rounded-lg border px-4 py-3 shadow-lg sm:max-w-[400px] sm:min-w-[min(280px,100%)] ${styles.bg} ${styles.border} transform transition-all duration-200 ease-out ${isExiting ? 'translate-x-4 opacity-0' : 'translate-x-0 opacity-100'} `}
    >
      {/* Icon */}
      <div className={`flex-shrink-0 ${styles.icon}`}>{icon}</div>

      {/* Message */}
      <div
        className={`min-w-0 text-sm font-medium [overflow-wrap:anywhere] ${styles.text}`}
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
          className={`col-span-2 col-start-2 row-start-2 mt-1 -mb-2 min-h-11 min-w-0 justify-self-start rounded !px-0 text-left text-sm font-medium underline underline-offset-2 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-current ${styles.text}`}
        >
          {config.action.label}
        </button>
      )}

      {/* Dismiss button: a 44px target; negative margins keep the toast's
          own size. Important padding beats the global button rule. */}
      <button
        type="button"
        onClick={handleDismiss}
        className={`col-start-3 row-start-1 -my-2.5 -mr-2.5 flex h-11 w-11 flex-shrink-0 items-center justify-center rounded !p-0 transition-colors hover:bg-white/10 ${styles.text}`}
        aria-label="Dismiss notification"
      >
        <SvgIcon
          size="inline"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M6 18L18 6M6 6l12 12"
          />
        </SvgIcon>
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

  return (
    <div
      className="pointer-events-none fixed top-[calc(4.25rem+env(safe-area-inset-top,0px))] right-3 left-3 z-50 flex flex-col gap-2 sm:top-[calc(4.75rem+env(safe-area-inset-top,0px))] sm:left-auto sm:w-96"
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
    setToasts((prev) => {
      const index = prev.findIndex(
        (toast) =>
          toast.message === config.message && toast.variant === config.variant,
      );
      if (index === -1) return [...prev, { ...config, id }];
      return prev.map((toast, i) => (i === index ? { ...config, id } : toast));
    });
    return id;
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) =>
      prev.some((t) => t.id === id) ? prev.filter((t) => t.id !== id) : prev,
    );
  }, []);

  const dismissAll = useCallback(() => {
    setToasts([]);
  }, []);

  const contextValue: ToastContextValue = useMemo(
    () => ({
      showToast,
      dismissToast,
      dismissAll,
    }),
    [dismissAll, dismissToast, showToast],
  );

  useEffect(() => {
    setToastRef(contextValue);
    return () => {
      if (toastRef === contextValue) {
        toastRef = null;
      }
    };
  }, [contextValue]);

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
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

/**
 * Set the toast reference for standalone usage
 * Call this from within a component that has access to the toast context
 */
export function setToastRef(ref: ToastContextValue): void {
  toastRef = ref;
}

/**
 * Show a toast from outside React components
 * Requires setToastRef to have been called
 */
export function toast(config: Omit<ToastConfig, 'id'>): void {
  if (toastRef) {
    toastRef.showToast(config);
  } else {
    logger.warn(
      'Toast: No toast provider found. Make sure ToastProvider is mounted.',
    );
  }
}

/**
 * Convenience helpers for common toast types
 */
export const toastHelpers = {
  success: (message: string, duration?: number): void =>
    toast({ message, variant: 'success', duration }),
  error: (message: string, duration?: number): void =>
    toast({ message, variant: 'error', duration }),
  warning: (message: string, duration?: number): void =>
    toast({ message, variant: 'warning', duration }),
  info: (message: string, duration?: number): void =>
    toast({ message, variant: 'info', duration }),
};

export default Toast;
