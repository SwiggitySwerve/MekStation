/**
 * The battle header's single primary action: advance the phase. It stays
 * disabled until every required action is resolved, so one press is enough.
 */

import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { PhaseAdvanceControlProps } from './TacticalTurnRail.types';

import { isAnyDialogOpen } from '../help/tacticalShortcuts';
import { RAIL_ACTION_CLASS } from './TacticalTurnRail.tokens';

export function PhaseAdvanceControl({
  control,
  waitingText,
  compact,
  className = '',
}: {
  readonly control: PhaseAdvanceControlProps;
  readonly waitingText?: React.ReactNode;
  readonly compact?: boolean;
  readonly className?: string;
}): React.ReactElement {
  const reasonId =
    control.disabled && control.disabledReason
      ? 'sp-advance-phase-button-reasons'
      : undefined;
  const hotkey = control.disabled ? undefined : control.hotkey;
  const button = React.useRef<HTMLButtonElement>(null);
  // Off a control, Enter follows the same button as a click.
  // Inputs, dialogs, disclosure summaries and focused actions own their keys.
  React.useEffect(() => {
    if (!hotkey) return;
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
  }, [hotkey]);

  return (
    <div
      role={control.waiting ? 'status' : undefined}
      className={`flex flex-shrink-0 items-center ${className}`}
    >
      <button
        type="button"
        ref={button}
        data-testid="sp-advance-phase-button"
        data-emphasis="primary"
        disabled={control.disabled}
        aria-disabled={control.disabled}
        aria-label={control.waiting ? control.label : undefined}
        aria-describedby={reasonId}
        aria-keyshortcuts={hotkey}
        title={control.disabledReason ?? control.label}
        onClick={control.onAdvance}
        // No colour transition: a lock action enables the moment the last
        // unit commits, and easing from the muted outline paints it grey.
        className={[
          'flex h-11 items-center gap-2 rounded-[3px] px-4 text-xs font-bold tracking-[0.08em] uppercase max-sm:max-w-[7.5rem] max-sm:!px-2 max-sm:!text-[13px] max-sm:!leading-tight max-sm:!tracking-normal sm:whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
          compact ? 'max-sm:w-11 max-sm:justify-center' : '',
          control.disabled
            ? 'cursor-not-allowed border border-tactical-border-strong bg-transparent text-tactical-text-muted focus-visible:outline-tactical-text'
            : RAIL_ACTION_CLASS,
        ].join(' ')}
      >
        {control.waiting && <AppIcon name="clock" size="inline" />}
        {compact && !control.waiting && (
          <AppIcon name="lock" size="inline" className="sm:!hidden" />
        )}
        <span
          className={compact && !control.waiting ? 'max-sm:sr-only' : undefined}
        >
          {control.waiting
            ? (waitingText ?? `${control.label} to act.`)
            : control.label}
        </span>
        {hotkey && (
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
    </div>
  );
}
