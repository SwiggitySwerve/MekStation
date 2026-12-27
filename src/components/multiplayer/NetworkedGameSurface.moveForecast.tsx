/**
 * Pre-submit consequences of the active local mover's chosen destination on
 * the hosted board: MP, heat, its own to-hit modifier, the defensive
 * modifier it would earn and the piloting checks the route queues. Shown
 * only as a forecast; the server's resolution stands.
 */
import React from 'react';

import type { NetworkedMovePreview } from '@/lib/multiplayer/hostedMovementPlan';

import { MOVEMENT_TYPE_LABEL } from '@/components/gameplay/movementTypeLabels';
import { boosterCheckName } from '@/components/gameplay/pilotingReadout';
import { MovementType } from '@/types/gameplay';

import { formatSigned } from '../gameplay/formatSigned';

export interface INetworkedMoveForecastProps {
  readonly movementType: MovementType;
  readonly compact?: boolean;
  /** Null when a destination is chosen but no forecast could be built. */
  readonly preview: NetworkedMovePreview | null;
}

export function NetworkedMoveForecast({
  movementType,
  preview,
  compact = false,
}: INetworkedMoveForecastProps): React.ReactElement {
  const mode = MOVEMENT_TYPE_LABEL[movementType] ?? movementType;
  return (
    <section
      data-testid="networked-move-forecast"
      aria-label="Move forecast"
      aria-live="polite"
      className="border-border-theme bg-surface-base/40 text-text-theme-primary rounded-lg border p-3 text-sm"
    >
      {!preview ? (
        <p data-testid="networked-move-forecast-unavailable">
          {mode} forecast unavailable for this destination.
        </p>
      ) : preview.kind === 'refused' ? (
        <p data-testid="networked-move-forecast-refused">
          {preview.blockedBy === 'stand'
            ? 'Cannot stand up. '
            : preview.blockedBy === 'budget'
              ? mode + ' is over budget. Change the mode, facing or route. '
              : mode + ' cannot reach this destination. '}
          {preview.details}
        </p>
      ) : (
        <>
          <dl className="flex flex-wrap gap-x-4 gap-y-1">
            <Fact label="Mode" value={mode} testId="mode" hideLabel={compact} />
            <Fact
              label="MP"
              value={
                compact && preview.budgetMp !== null
                  ? String(preview.mpCost) + '/' + preview.budgetMp
                  : String(preview.mpCost)
              }
              testId="mp"
            />
            <Fact
              label="Heat"
              value={formatSigned(preview.forecast.heatGenerated)}
              testId="heat"
            />
            <Fact
              label="Own to-hit"
              value={
                movementType === MovementType.Sprint
                  ? 'No Attacks'
                  : formatSigned(preview.forecast.attackerToHitModifier)
              }
              testId="to-hit"
            />
            <Fact
              label="Defense"
              value={formatSigned(preview.forecast.evasion)}
              testId="evasion"
            />
          </dl>
          {preview.forecast.checks.length === 0 ? (
            <p
              data-testid="networked-move-forecast-no-checks"
              className={compact ? 'sr-only' : 'text-text-theme-secondary mt-1'}
            >
              No piloting checks on this route.
            </p>
          ) : (
            <ul
              aria-label="Piloting checks"
              data-testid="networked-move-forecast-checks"
              className="mt-1 list-disc pl-5"
            >
              {preview.forecast.checks.map((check) => (
                <li key={check.step + ':' + check.reason}>
                  {boosterCheckName(check.reasonCode) ?? check.reason} at{' '}
                  {check.hex.q}, {check.hex.r}
                  {check.targetNumber !== undefined &&
                    ' — needs ' + check.targetNumber + '+'}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function Fact({
  label,
  value,
  testId,
  hideLabel = false,
}: {
  readonly hideLabel?: boolean;
  readonly label: string;
  readonly value: string;
  readonly testId: string;
}): React.ReactElement {
  return (
    <div className="flex gap-1">
      <dt className={hideLabel ? 'sr-only' : 'text-text-theme-secondary'}>
        {label}
      </dt>
      <dd data-testid={'networked-move-forecast-' + testId}>{value}</dd>
    </div>
  );
}
