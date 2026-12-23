/**
 * Review of one server recovery quote: what it does, what it costs, which
 * stock it uses or buys, the dates it moves and the readiness it projects.
 * Every figure is the server's.
 */
import { useId, type ReactElement } from 'react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';
import type { ISoloRecoveryQuote } from '@/types/campaign/SoloRecovery';

import { Badge } from '@/components/ui';
import { formatCostFull } from '@/utils/formatting/gameValueFormatters';

import {
  pilotNameFor,
  READINESS_LABEL,
} from '../deployment/soloDeploymentModel';
import { subPanelClass } from '../deployment/SoloDeploymentSections';
import {
  costLabel,
  dayOf,
  daysLabel,
  recoveryUnitSuffix,
  stockLine,
} from './soloRecoveryModel';

const READINESS_BADGE = {
  eligible: 'success',
  risky: 'warning',
  blocked: 'red',
} as const;

const subheadingClass =
  'text-text-theme-muted text-xs font-semibold tracking-wide uppercase';

export function SoloRecoveryReview({
  desk,
  quote,
}: {
  readonly desk: ISoloOperationDesk;
  readonly quote: ISoloRecoveryQuote;
}): ReactElement {
  const headingId = useId();
  const pilot = quote.pilotId ? pilotNameFor(desk, quote.pilotId) : undefined;
  const from = dayOf(desk.currentDate);
  const to = dayOf(quote.endsOn);
  const facts: readonly [string, string][] = [
    ['Cost', costLabel(quote.cost)],
    ...(quote.upkeep > 0
      ? [['Pay and upkeep', costLabel(quote.upkeep)] as [string, string]]
      : []),
    ['Balance after', formatCostFull(quote.balanceAfter)],
    ['Time', daysLabel(quote.days)],
    ['Date', from === to ? `${from} (unchanged)` : `${from} → ${to}`],
    ...(pilot ? [['Pilot', pilot] as [string, string]] : []),
  ];
  return (
    <section
      aria-labelledby={headingId}
      className={`${subPanelClass} space-y-3`}
      data-testid="recovery-details"
    >
      <div>
        <h3
          id={headingId}
          className="text-text-theme-primary text-sm font-semibold"
        >
          {quote.title}
          {recoveryUnitSuffix(desk, quote.unitId)}
        </h3>
        {quote.details.length > 0 && (
          <ul className="text-text-theme-secondary mt-1 list-disc space-y-0.5 pl-5 text-sm">
            {quote.details.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        )}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr_auto_1fr]">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-text-theme-muted">{label}</dt>
            <dd className="text-text-theme-primary tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {quote.days > 0 && (
        <p className="text-text-theme-secondary text-xs">
          Contract offers refresh on {to}, and the other orders are requoted.
        </p>
      )}
      {quote.stock.length > 0 && (
        <div>
          <h4 className={subheadingClass}>Parts</h4>
          <ul className="mt-1 space-y-1 text-sm">
            {quote.stock.map((stock) => (
              <li
                key={stock.partId}
                data-testid={`recovery-stock-${stock.partId}`}
                className="flex flex-wrap justify-between gap-x-3"
              >
                <span className="text-text-theme-primary min-w-0 break-words">
                  {stock.partId}
                </span>{' '}
                <span className="text-text-theme-secondary tabular-nums">
                  {stockLine(stock)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {quote.readiness.length > 0 && (
        <div>
          <h4 className={subheadingClass}>Readiness after this order</h4>
          <ul className="mt-1 space-y-1.5 text-sm">
            {quote.readiness.map((row) => {
              const unit = desk.units.find((u) => u.unit.unitId === row.unitId);
              return (
                <li
                  key={row.unitId}
                  data-testid={`recovery-readiness-${row.unitId}`}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1"
                >
                  <span className="text-text-theme-primary font-medium">
                    {unit?.unit.unitName ?? 'Unknown unit'}
                    {recoveryUnitSuffix(desk, row.unitId)}
                  </span>{' '}
                  {unit && (
                    <span className="text-text-theme-muted text-xs">
                      now {READINESS_LABEL[unit.status]} →
                    </span>
                  )}{' '}
                  <Badge variant={READINESS_BADGE[row.status]} size="sm">
                    {READINESS_LABEL[row.status]}
                  </Badge>
                  {row.reason && (
                    <span className="text-text-theme-secondary basis-full text-xs">
                      {row.reason}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
