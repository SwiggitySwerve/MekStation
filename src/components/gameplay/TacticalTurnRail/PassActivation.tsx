import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { TacticalTurnRailProps } from './TacticalTurnRail.types';

/** Ends the activation without an order, or the phase where nobody can pass. */
export function PassActivation({
  control: passControl,
  melee,
}: {
  readonly control: NonNullable<TacticalTurnRailProps['passControl']>;
  readonly melee: boolean;
}): React.ReactElement {
  const reasonId = React.useId();
  const reason = passControl.disabled && passControl.disabledReason;
  const label = passControl.endsPhase?.label ?? 'Pass Activation';
  const icon =
    passControl.endsPhase?.icon ?? (melee ? 'no-melee' : 'skip-forward');
  return (
    <>
      <button
        type="button"
        data-testid="pass-activation"
        aria-label={label}
        aria-describedby={reason ? reasonId : undefined}
        title={
          passControl.endsPhase ? label : `${label} · ${passControl.unitName}`
        }
        disabled={passControl.disabled}
        onClick={passControl.onPass}
      >
        <AppIcon name={icon} className="size-5" />
      </button>
      {reason && (
        <span hidden id={reasonId}>
          {reason}
        </span>
      )}
    </>
  );
}
