/** @spec openspec/specs/toast-notifications/spec.md */
import { createContext, useCallback, useRef, useState } from 'react';

import { useToast, type ToastConfig } from '@/components/shared/Toast';

/** Only the library controller owns the confirmation. Standalone previews have none. */
export const DismissUnitLoadConfirmation = createContext<(() => void) | null>(
  null,
);

interface IUnitLoadFeedback {
  unitLoadError: string | null;
  clearUnitLoadError: () => void;
  dismissLoadConfirmation: () => void;
  showLoadFeedback: (notification: Omit<ToastConfig, 'id'>) => void;
}

/** @spec openspec/specs/multi-unit-tabs/spec.md */
export function useUnitLoadFeedback(dialogOpen: boolean): IUnitLoadFeedback {
  const { showToast, dismissToast } = useToast();
  const [unitLoadError, setUnitLoadError] = useState<string | null>(null);
  const clearUnitLoadError = useCallback(() => setUnitLoadError(null), []);
  const confirmation = useRef<string | null>(null);
  const dismissLoadConfirmation = useCallback(() => {
    if (!confirmation.current) return;
    dismissToast(confirmation.current);
    confirmation.current = null;
  }, [dismissToast]);
  const showLoadFeedback = useCallback(
    (notification: Omit<ToastConfig, 'id'>) => {
      // A modal covers page-level notifications. Quick Start has no modal.
      if (dialogOpen && notification.variant === 'error') {
        setUnitLoadError(notification.message);
      } else if (notification.variant === 'success') {
        dismissLoadConfirmation();
        confirmation.current = showToast(notification);
      } else {
        showToast(notification);
      }
    },
    [dialogOpen, dismissLoadConfirmation, showToast],
  );
  return {
    unitLoadError,
    clearUnitLoadError,
    dismissLoadConfirmation,
    showLoadFeedback,
  };
}
