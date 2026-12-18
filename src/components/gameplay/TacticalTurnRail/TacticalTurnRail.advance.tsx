/**
 * The battle header's single primary action: advance the phase.
 *
 * @spec openspec/changes/add-tactical-turn-order-and-phase-rail/specs/tactical-map-interface/spec.md
 *   "Phase Progression Controls" ADDED requirement
 */

import React, { useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { DialogTemplate } from '@/components/ui/DialogTemplate';

import type { PhaseAdvanceControlProps } from './TacticalTurnRail.types';

import { isAnyDialogOpen } from '../help/tacticalShortcuts';
import { RAIL_ACTION_CLASS } from './TacticalTurnRail.tokens';

export function PhaseAdvanceControl({
  control,
  compact,
  inlineConfirmation = false,
  className = '',
}: {
  readonly control: PhaseAdvanceControlProps;
  readonly compact?: boolean;
  /** The map keeps focusable confirm/cancel controls at the advance button. */
  readonly inlineConfirmation?: boolean;
  readonly className?: string;
}): React.ReactElement {
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const closeConfirmation = () => setConfirmationOpen(false);
  const confirmAdvance = () => {
    if (control.disabled) return;
    closeConfirmation();
    control.onAdvance();
  };
  const reasonId =
    control.disabled && control.disabledReason
      ? 'sp-advance-phase-button-reasons'
      : undefined;
  const hotkey = control.disabled ? undefined : control.hotkey;
  const button = React.useRef<HTMLButtonElement>(null);
  const cancel = React.useRef<HTMLButtonElement>(null);
  const confirming =
    inlineConfirmation && confirmationOpen && !control.disabled;
  React.useEffect(() => {
    if (!inlineConfirmation || !confirmationOpen) return;
    if (control.disabled) {
      setConfirmationOpen(false);
      return;
    }
    cancel.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || isAnyDialogOpen())
        return;
      event.preventDefault();
      setConfirmationOpen(false);
      button.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inlineConfirmation, confirmationOpen, control.disabled]);
  // Off a control, Enter follows the same button (and confirmation) as a click.
  // Inputs, dialogs, disclosure summaries and focused actions own their keys.
  React.useEffect(() => {
    if (!hotkey || confirmationOpen) return;
    const advance = (event: KeyboardEvent) => {
      if (
        event.key !== hotkey ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      const target = event.target;
      if (
        target instanceof Element &&
        target !== document.body &&
        target !== document.documentElement &&
        !target.matches('svg[tabindex="0"]')
      )
        return;
      if (isAnyDialogOpen()) return;
      event.preventDefault();
      button.current?.click();
    };
    window.addEventListener('keydown', advance);
    return () => window.removeEventListener('keydown', advance);
  }, [confirmationOpen, hotkey]);

  return (
    <div className={`flex flex-shrink-0 items-center ${className}`}>
      {confirming && (
        <button
          type="button"
          ref={cancel}
          aria-label="Cancel"
          title="Cancel"
          className="text-tactical-text-strong size-11 shrink-0"
          onClick={() => {
            closeConfirmation();
            button.current?.focus({ preventScroll: true });
          }}
        >
          <AppIcon name="close" className="size-5" />
        </button>
      )}
      <button
        type="button"
        ref={button}
        data-confirming={confirming || undefined}
        aria-label={confirming ? 'Confirm ' + control.label : undefined}
        data-testid="sp-advance-phase-button"
        data-emphasis="primary"
        disabled={control.disabled}
        aria-disabled={control.disabled}
        aria-describedby={reasonId}
        aria-keyshortcuts={hotkey}
        title={control.disabledReason ?? control.label}
        onClick={() => {
          if (control.disabled) return;
          if (confirming) confirmAdvance();
          else if (control.requiresConfirmation) setConfirmationOpen(true);
          else control.onAdvance();
        }}
        // No colour transition: a lock action enables the moment the last
        // unit commits, and easing from the muted outline paints it grey.
        className={[
          'flex h-11 items-center gap-2 rounded-[3px] px-4 text-xs font-bold tracking-[0.08em] uppercase max-sm:max-w-[7.5rem] max-sm:!px-2 max-sm:!text-[11px] max-sm:!leading-tight max-sm:!tracking-normal sm:whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
          compact ? 'max-sm:w-11 max-sm:justify-center' : '',
          control.disabled
            ? 'cursor-not-allowed border border-tactical-border-strong bg-transparent text-tactical-text-muted focus-visible:outline-tactical-text'
            : RAIL_ACTION_CLASS,
        ].join(' ')}
      >
        {confirming ? (
          <AppIcon name="check" className="size-5" />
        ) : (
          compact && (
            <AppIcon name="lock" size="inline" className="sm:!hidden" />
          )
        )}
        <span
          className={
            confirming ? 'sr-only' : compact ? 'max-sm:sr-only' : undefined
          }
        >
          {control.label}
        </span>
        {!confirming && hotkey && (
          <kbd className="border-tactical-surface/30 hidden rounded-[2px] border px-1 font-mono text-[10px] font-semibold tracking-normal normal-case lg:inline">
            {hotkey}
          </kbd>
        )}
      </button>
      {reasonId && (
        <span
          id={reasonId}
          data-testid="sp-advance-phase-button-reasons"
          className="sr-only"
        >
          {control.disabledReason}
        </span>
      )}
      {!inlineConfirmation && (
        <DialogTemplate
          isOpen={confirmationOpen}
          onClose={closeConfirmation}
          title={`${control.label}?`}
          footer={
            <>
              <Button variant="secondary" onClick={closeConfirmation}>
                Cancel
              </Button>
              <Button disabled={control.disabled} onClick={confirmAdvance}>
                Confirm {control.label}
              </Button>
            </>
          }
        >
          <p>{control.disabledReason ?? 'Continue to the next phase?'}</p>
        </DialogTemplate>
      )}
    </div>
  );
}
