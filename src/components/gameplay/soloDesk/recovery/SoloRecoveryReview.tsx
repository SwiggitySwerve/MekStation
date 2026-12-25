/**
 * Review of one server recovery quote: what it does, what it costs, which
 * stock it uses or buys, the dates it moves and the readiness it projects.
 * Every figure is the server's.
 */
import type { ComponentProps, ReactElement } from 'react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';
import type { ISoloRecoveryQuote } from '@/types/campaign/SoloRecovery';

import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { readinessStatusVariant } from '@/components/campaign/missionLaunchReadinessPanel';
import { Badge } from '@/components/ui';
import {
  formatCampaignDate,
  withCampaignDates,
} from '@/lib/campaign/campaignCalendar';
import { displayPartNames } from '@/lib/campaign/repair/partDisplayName';
import { formatCBills } from '@/types/campaign/Money';

import {
  pilotNameFor,
  READINESS_LABEL,
} from '../deployment/soloDeploymentModel';
import {
  costLabel,
  daysLabel,
  recoveryUnitSuffix,
  stockLine,
} from './soloRecoveryModel';

const subheadingClass =
  'text-text-theme-muted text-xs font-semibold tracking-wide uppercase';

export function SoloRecoveryReview({
  desk,
  quote,
}: {
  readonly desk: ISoloOperationDesk;
  readonly quote: ISoloRecoveryQuote;
}): ReactElement {
  const pilot = quote.pilotId ? pilotNameFor(desk, quote.pilotId) : undefined;
  const from = formatCampaignDate(desk.currentDate);
  const to = formatCampaignDate(quote.endsOn);
  const facts: ComponentProps<typeof CampaignFactList>['facts'] = [
    { label: 'Cost', value: costLabel(quote.cost) },
    ...(quote.upkeep > 0
      ? [{ label: 'Pay and upkeep', value: costLabel(quote.upkeep) }]
      : []),
    { label: 'Balance after', value: formatCBills(quote.balanceAfter) },
    { label: 'Time', value: daysLabel(quote.days) },
    {
      label: 'Date',
      value: from === to ? `${from} (unchanged)` : `${from} → ${to}`,
    },
    ...(pilot ? [{ label: 'Pilot', value: pilot }] : []),
  ];
  return (
    <CampaignPanel
      level={3}
      title={`${quote.title}${recoveryUnitSuffix(desk, quote.unitId)}`}
      data-testid="recovery-details"
    >
      <div className="space-y-3">
        {quote.details.length > 0 && (
          <ul className="text-text-theme-secondary list-disc space-y-0.5 pl-5 text-sm">
            {quote.details.map((line, index) => (
              <li key={index}>{withCampaignDates(line)}</li>
            ))}
          </ul>
        )}
        <CampaignFactList className="sm:grid-cols-2" facts={facts} />
        {quote.checks && (
          <div data-testid="recovery-checks">
            <h4 className={subheadingClass}>Checks During These Days</h4>
            <ul className="text-text-theme-secondary mt-1 list-disc space-y-0.5 pl-5 text-sm break-words">
              {quote.checks.lines.map((line) => (
                <li key={line}>{withCampaignDates(line)}</li>
              ))}
            </ul>
            <p className="text-text-theme-secondary mt-1 text-xs">
              Results are known only after you accept.
              {quote.checks.balanceMayChange &&
                ' Money paid or taken because of them is not in these figures, so the balance can differ.'}
            </p>
          </div>
        )}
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
                    {displayPartNames(stock.partId)}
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
                const unit = desk.units.find(
                  (u) => u.unit.unitId === row.unitId,
                );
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
                    <Badge
                      variant={readinessStatusVariant(row.status)}
                      size="sm"
                    >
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
      </div>
    </CampaignPanel>
  );
}
