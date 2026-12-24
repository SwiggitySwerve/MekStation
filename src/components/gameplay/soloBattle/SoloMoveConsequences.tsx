/**
 * What an accepted Solo Operations move costs before it is sent: defense,
 * heat, own-fire penalty and each piloting roll with its target number and
 * hex. Figures come from `forecastAcceptedMove`; wording reuses the
 * Movement Intent Composer's consequence formatting.
 */
import React, { useId } from 'react';

import type { IBudgetOption, MovementType } from '@/types/gameplay';
import type { IAcceptedMoveForecast } from '@/utils/gameplay/movement/acceptedMoveForecast';

import { AppIcon } from '@/components/ui/AppIcon';

import {
  describeConsequences,
  formatCheckWarning,
  formatConsequenceLine,
} from '../MovementIntentComposer/movementConsequences';

export interface IMoveConsequencesProps {
  readonly mode: MovementType;
  readonly budgetMp: number;
  readonly mpCost: number;
  readonly forecast: IAcceptedMoveForecast;
}

export function MoveConsequences({
  mode,
  budgetMp,
  mpCost,
  forecast,
}: IMoveConsequencesProps): React.ReactElement {
  const describedBy = useId();
  const budget: IBudgetOption = {
    mode,
    budgetMp,
    ledgerMp: mpCost,
    affordable: true,
    heatGenerated: forecast.heatGenerated,
    attackerToHitModifier: forecast.attackerToHitModifier,
    evasion: forecast.evasion,
    checks: forecast.checks,
  };
  return (
    <div className="flex flex-col gap-1 text-xs">
      <p
        data-testid="solo-move-consequences"
        aria-describedby={describedBy}
        className="text-text-theme-secondary"
      >
        {formatConsequenceLine(budget)}
      </p>
      <span id={describedBy} className="sr-only">
        {describeConsequences(budget)}
      </span>
      {forecast.checks.length > 0 && (
        <ul
          aria-label="Piloting rolls"
          className="text-tactical-warning flex flex-col gap-1"
        >
          {forecast.checks.map((check) => (
            <li key={`${check.step}:${check.reason}`}>
              <AppIcon name="warning" size="inline" />{' '}
              {formatCheckWarning(budget, check)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
