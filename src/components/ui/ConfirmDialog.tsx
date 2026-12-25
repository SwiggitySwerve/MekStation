import React, { useId } from 'react';

import { Button } from './Button';
import { Dialog } from './Dialog';
import { Notice } from './Notice';

interface ConfirmDialogProps {
  isOpen: boolean;
  /** The question, for example "Delete Pilot?". */
  title: string;
  /** What happens, and whether it can be undone. */
  children: React.ReactNode;
  /** The action in words, never "OK" or "Yes". */
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Red for something that is lost; `primary` for the rest. */
  tone?: 'danger' | 'primary';
  /** The action runs: both buttons are off and the dialog stays. */
  busy?: boolean;
  /** The action cannot run yet: `children` say why. */
  confirmDisabled?: boolean;
  /** Why the action failed. */
  error?: string | null;
  /** Above another dialog. */
  topLayer?: boolean;
  confirmTestId?: string;
}

/** Asks before something that cannot be undone. */
export function ConfirmDialog({
  isOpen,
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  tone = 'danger',
  busy = false,
  confirmDisabled = false,
  error,
  topLayer,
  confirmTestId = 'confirm-delete-btn',
}: ConfirmDialogProps): React.ReactElement {
  const bodyId = useId();
  return (
    <Dialog
      isOpen={isOpen}
      onClose={onCancel}
      title={title}
      topLayer={topLayer}
      className="w-full max-w-md"
      preventClose={busy}
      ariaDescribedBy={bodyId}
      data-testid="delete-confirm-dialog"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={onCancel}
            disabled={busy}
            data-testid="cancel-delete-btn"
          >
            Cancel
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger-confirm' : tone}
            onClick={onConfirm}
            isLoading={busy}
            disabled={confirmDisabled}
            data-testid={confirmTestId}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div
        id={bodyId}
        className="text-text-theme-secondary text-sm [overflow-wrap:anywhere]"
      >
        {children}
      </div>
      <Notice>{error}</Notice>
    </Dialog>
  );
}
