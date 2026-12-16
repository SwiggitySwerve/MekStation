/**
 * The battle header's single primary action: advance the phase.
 *
 * @spec openspec/changes/add-tactical-turn-order-and-phase-rail/specs/tactical-map-interface/spec.md
 *   "Phase Progression Controls" ADDED requirement
 */

import React, { useState } from 'react';

import { Button } from '@/components/ui/Button';
import { DialogTemplate } from '@/components/ui/DialogTemplate';

import type { PhaseAdvanceControlProps } from './TacticalTurnRail.types';

import { RAIL_ACTION_CLASS } from './TacticalTurnRail.tokens';

export function PhaseAdvanceControl({
  control,
  className = '',
}: {
  readonly control: PhaseAdvanceControlProps;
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
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], dialog[open]',
        )
      )
        return;
      event.preventDefault();
      button.current?.click();
    };
    window.addEventListener('keydown', advance);
    return () => window.removeEventListener('keydown', advance);
  }, [confirmationOpen, hotkey]);

  return (
    <div className={`flex flex-shrink-0 items-center ${className}`}>
      <button
        type="button"
        ref={button}
        data-testid="sp-advance-phase-button"
        data-emphasis="primary"
        disabled={control.disabled}
        aria-disabled={control.disabled}
        aria-describedby={reasonId}
        aria-keyshortcuts={hotkey}
        title={control.disabledReason ?? control.label}
        onClick={() => {
          if (control.disabled) return;
          if (control.requiresConfirmation) setConfirmationOpen(true);
          else control.onAdvance();
        }}
        className={[
          'flex h-11 items-center gap-2 rounded-[3px] px-4 text-xs font-bold tracking-[0.08em] whitespace-nowrap uppercase transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
          control.disabled
            ? 'cursor-not-allowed border border-tactical-border-strong bg-transparent text-tactical-text-muted focus-visible:outline-tactical-text'
            : RAIL_ACTION_CLASS,
        ].join(' ')}
      >
        <span>{control.label}</span>
        {hotkey && (
          <kbd className="border-tactical-surface/30 rounded-[2px] border px-1 font-mono text-[10px] font-semibold tracking-normal normal-case">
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
    </div>
  );
}
