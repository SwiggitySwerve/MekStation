import React, { useState } from 'react';

import type { TurnoverDepartureEvent } from '@/lib/campaign/dayAdvancement';

import { RollText } from '@/components/gameplay/RollText';
import { AppIcon } from '@/components/ui/AppIcon';
import { LogHeading, LogRow } from '@/components/ui/Log';
import { KindLogRow, KindSign } from '@/components/ui/LogKind';
import { Money } from '@/types/campaign/Money';

interface TurnoverReportPanelProps {
  departures: readonly TurnoverDepartureEvent[];
}

function Departure({
  departure,
}: {
  readonly departure: TurnoverDepartureEvent;
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false);
  const reasons = departure.modifiers.filter(({ value }) => value !== 0);
  return (
    <>
      <KindLogRow
        kind="left"
        word=""
        onSelect={() => setExpanded((open) => !open)}
        aria-expanded={expanded}
        title="Show What Counted"
        text={
          <>
            <span className="font-semibold">{departure.personName}</span>{' '}
            <span
              className={
                departure.departureType === 'deserted'
                  ? 'text-red-400'
                  : 'text-amber-400'
              }
            >
              {departure.departureType === 'deserted' ? 'Deserted' : 'Retired'}
            </span>
          </>
        }
        detail={
          <RollText
            text={`(rolled ${departure.roll}, needed ${departure.targetNumber})`}
          />
        }
        result={
          <span className="flex items-center gap-1">
            {departure.payoutAmount > 0 && (
              <span>
                <KindSign kind="moneyOut" word="Payout" />{' '}
                {new Money(departure.payoutAmount).format()}
              </span>
            )}
            <AppIcon
              name={expanded ? 'chevron-up' : 'chevron-down'}
              size="inline"
            />
          </span>
        }
      />
      {expanded &&
        reasons.map(({ modifierId, displayName, value }) => (
          <LogRow
            key={modifierId}
            className="pl-7!"
            muted
            text={<span>{displayName}</span>}
            result={
              <span className={value > 0 ? 'text-red-400' : 'text-green-400'}>
                {value > 0 ? `+${value}` : value}
              </span>
            }
          />
        ))}
    </>
  );
}

/** Who left the company, with the roll that decided it. */
export function TurnoverReportPanel({
  departures,
}: TurnoverReportPanelProps): React.ReactElement | null {
  if (departures.length === 0) return null;
  return (
    <div data-testid="turnover-report-panel">
      <LogHeading>Personnel Departures ({departures.length})</LogHeading>
      {departures.map((departure) => (
        <Departure key={departure.personId} departure={departure} />
      ))}
    </div>
  );
}
