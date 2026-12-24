/**
 * Confirmation for the GM's veto (umbrella 19.3).
 *
 * Veto is the destructive authority action on the review surface: it
 * rejects another player's proposal, and unlike Preview / Manual / GM Fix
 * it is genuinely wired to a transport. So it asks first.
 */

import React, { useId, useRef } from 'react';

import { Button, Dialog } from '@/components/ui';

import { useDialogFocus } from './useDialogFocus';

export interface VetoConfirmationDialogProps {
  /** Human-readable description of the proposal being rejected. */
  readonly effectSummary: string;
  /** Confirms the veto. */
  readonly onConfirm: () => void;
  /** Backs out, deciding nothing. */
  readonly onCancel: () => void;
  /** Where focus goes when the opener is gone by the time the dialog closes. */
  readonly fallbackFocusRef: React.RefObject<HTMLElement | null>;
}

/** The veto confirmation. Renders only while a veto is pending. */
export function VetoConfirmationDialog({
  effectSummary,
  onConfirm,
  onCancel,
  fallbackFocusRef,
}: VetoConfirmationDialogProps): React.ReactElement {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const descriptionId = useId();

  // Focus starts on the confirm control: the keyboard user lands on the
  // action, and Shift+Tab from there reaches Cancel.
  useDialogFocus(confirmRef, fallbackFocusRef);

  return (
    <Dialog
      isOpen
      onClose={onCancel}
      title="Veto This Proposal?"
      hideCloseButton
      className="w-full max-w-md"
      ariaDescribedBy={descriptionId}
      data-testid="veto-confirmation"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" data-testid="veto-cancel" onClick={onCancel}>
            Keep Proposal
          </Button>
          <Button
            ref={confirmRef}
            variant="danger-confirm"
            data-testid="veto-confirm"
            onClick={onConfirm}
          >
            Veto Proposal
          </Button>
        </div>
      }
    >
      <p id={descriptionId} className="text-text-theme-secondary text-sm">
        {effectSummary}
      </p>
      <p className="text-text-theme-secondary text-sm">
        The proposing player is told their proposal was vetoed. This cannot be
        undone from here.
      </p>
    </Dialog>
  );
}
