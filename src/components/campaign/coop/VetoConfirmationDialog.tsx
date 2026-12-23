/**
 * Confirmation for the GM's veto (umbrella 19.3).
 *
 * Veto is the destructive authority action on the review surface: it
 * rejects another player's proposal, and unlike Preview / Manual / GM Fix
 * it is genuinely wired to a transport. So it asks first.
 *
 * WHY NOT `DialogTemplate`. The shipped modal stack (ModalOverlay ->
 * DialogTemplate) supplies the overlay, the Escape handler and a focus
 * trap, and it would have been the obvious base. Two things stopped it.
 * It puts `aria-labelledby` on the CONTENT div rather than on the element
 * carrying `role="dialog"`, so the dialog has no accessible name - a
 * screen reader announces "dialog" and nothing else. And it never
 * restores focus on close, which drops a keyboard user on <body>. Both
 * are real defects in shared UI with fifteen consumers; fixing them there
 * is the correct fix but not this seam's, so this dialog is built here
 * and the gaps are recorded rather than inherited silently.
 *
 * The focus trap itself is NOT re-implemented: `trapFocus` already exists
 * in `src/utils/accessibility.ts`, reached through `useDialogFocus`, which
 * the co-op session dialogs share. ModalOverlay duplicates it inline; a
 * third copy is how the three drift apart.
 */

import React, { useId, useRef } from 'react';

import { useDialogFocus } from './useDialogFocus';

export interface VetoConfirmationDialogProps {
  /** Human-readable description of the proposal being rejected. */
  readonly effectSummary: string;
  /** Confirms the veto. */
  readonly onConfirm: () => void;
  /** Backs out, deciding nothing. */
  readonly onCancel: () => void;
  /**
   * Where focus goes when the opener is gone by the time the dialog
   * closes - the row a committed decision removed, typically. Without it
   * focus would be restored onto a detached node, which silently means
   * <body>.
   */
  readonly fallbackFocusRef: React.RefObject<HTMLElement | null>;
}

/** The veto confirmation. Renders only while a veto is pending. */
export function VetoConfirmationDialog({
  effectSummary,
  onConfirm,
  onCancel,
  fallbackFocusRef,
}: VetoConfirmationDialogProps): React.ReactElement {
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  // Focus starts on the confirm control rather than the dialog container:
  // the keyboard user lands on the action, and Shift+Tab from there reaches
  // Cancel, so both answers are one key away.
  useDialogFocus({
    dialogRef,
    initialRef: confirmRef,
    fallbackRef: fallbackFocusRef,
    onCancel,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        ref={dialogRef}
        data-testid="veto-confirmation"
        role="dialog"
        aria-modal="true"
        // On the element carrying the role, so the dialog has a name.
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="bg-surface-base border-border-theme w-full max-w-md rounded-lg border p-4 shadow-xl"
      >
        <h4
          id={titleId}
          className="text-text-theme-primary text-sm font-semibold"
        >
          Veto this proposal?
        </h4>
        <p
          id={descriptionId}
          className="text-text-theme-secondary mt-2 text-xs"
        >
          {effectSummary}
        </p>
        <p className="text-text-theme-secondary mt-2 text-xs">
          The proposing player is told their proposal was vetoed. This cannot be
          undone from here.
        </p>
        {/* Wraps rather than scrolls, so both answers stay reachable on a
            narrow viewport. */}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            data-testid="veto-cancel"
            onClick={onCancel}
            className="border-border-theme bg-surface-base text-text-theme-primary hover:bg-surface-raised focus:ring-border-theme min-h-[44px] rounded-lg border px-3 py-1.5 text-sm font-medium focus:ring-2 focus:outline-none"
          >
            Keep proposal
          </button>
          <button
            ref={confirmRef}
            type="button"
            data-testid="veto-confirm"
            onClick={onConfirm}
            className="min-h-[44px] rounded-lg border border-red-500/50 bg-red-600/20 px-3 py-1.5 text-sm font-medium text-red-200 hover:bg-red-600/30 focus:ring-2 focus:ring-red-400 focus:outline-none"
          >
            Veto proposal
          </button>
        </div>
      </div>
    </div>
  );
}

export default VetoConfirmationDialog;
