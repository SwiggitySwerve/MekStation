/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { TacticalTurnRailProps } from './TacticalTurnRail.types';
export function PassActivation({
  control: passControl,
  expanded = false,
  iconOnly = false,
}: {
  readonly control: NonNullable<TacticalTurnRailProps['passControl']>;
  readonly expanded?: boolean;
  readonly iconOnly?: boolean;
}): React.ReactElement {
  const reasonId = React.useId();
  const reason = passControl.disabled && passControl.disabledReason;
  return (
    <>
      <button
        type="button"
        aria-label="Pass activation"
        aria-describedby={reason ? reasonId : undefined}
        title={`Pass activation · ${passControl.unitName}`}
        disabled={passControl.disabled}
        onClick={passControl.onPass}
        className="border-tactical-border-strong text-tactical-text hover:bg-tactical-surface-hover focus-visible:outline-tactical-text-strong h-11 min-w-11 shrink-0 rounded-[3px] border !px-2 !text-xs font-semibold focus-visible:outline focus-visible:outline-2 lg:order-last lg:mx-2 lg:self-center"
      >
        {iconOnly ? (
          <AppIcon name="arrow-right" className="size-5" />
        ) : expanded ? (
          'Pass activation'
        ) : (
          'Pass'
        )}
      </button>
      {reason && (
        <span hidden id={reasonId}>
          {reason}
        </span>
      )}
    </>
  );
}
