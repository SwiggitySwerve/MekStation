import { Card } from '@/components/ui';
import { SvgIcon } from '@/components/ui/SvgIcon';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import {
  DayReport,
  HealedPersonEvent,
  ExpiredContractEvent,
  DailyCostBreakdown,
  TurnoverDepartureEvent,
} from '@/lib/campaign/dayAdvancement';
import { Money } from '@/types/campaign/Money';

import { TurnoverReportPanel } from './TurnoverReportPanel';

interface DayReportPanelProps {
  reports: DayReport[];
  onDismiss: () => void;
}

function aggregateCosts(reports: DayReport[]): DailyCostBreakdown {
  let salariesTotal = 0;
  let maintenanceTotal = 0;
  let loanRepaymentTotal = 0;
  let maxPersonnel = 0;
  let maxUnits = 0;

  for (const report of reports) {
    salariesTotal += report.costs.salaries.amount;
    maintenanceTotal += report.costs.maintenance.amount;
    // `loanRepayment` is optional on older serialized reports — default
    // to zero so an aggregate over pre-CP2b reports still sums cleanly.
    loanRepaymentTotal += report.costs.loanRepayment?.amount ?? 0;
    maxPersonnel = Math.max(maxPersonnel, report.costs.personnelCount);
    maxUnits = Math.max(maxUnits, report.costs.unitCount);
  }

  return {
    salaries: new Money(salariesTotal),
    maintenance: new Money(maintenanceTotal),
    loanRepayment: new Money(loanRepaymentTotal),
    total: new Money(salariesTotal + maintenanceTotal + loanRepaymentTotal),
    personnelCount: maxPersonnel,
    unitCount: maxUnits,
  };
}

function collectHealedPersonnel(reports: DayReport[]): HealedPersonEvent[] {
  const seen = new Set<string>();
  const result: HealedPersonEvent[] = [];

  for (const report of reports) {
    for (const evt of report.healedPersonnel) {
      if (!seen.has(evt.personId)) {
        seen.add(evt.personId);
        result.push(evt);
      }
    }
  }

  return result;
}

function collectExpiredContracts(reports: DayReport[]): ExpiredContractEvent[] {
  const seen = new Set<string>();
  const result: ExpiredContractEvent[] = [];

  for (const report of reports) {
    for (const evt of report.expiredContracts) {
      if (!seen.has(evt.contractId)) {
        seen.add(evt.contractId);
        result.push(evt);
      }
    }
  }

  return result;
}

function collectTurnoverDepartures(
  reports: DayReport[],
): TurnoverDepartureEvent[] {
  const seen = new Set<string>();
  const result: TurnoverDepartureEvent[] = [];

  for (const report of reports) {
    for (const evt of report.turnoverDepartures) {
      if (!seen.has(evt.personId)) {
        seen.add(evt.personId);
        result.push(evt);
      }
    }
  }

  return result;
}

interface DayReportDayBodyProps {
  costs: DailyCostBreakdown;
  healedPersonnel: readonly HealedPersonEvent[];
  expiredContracts: readonly ExpiredContractEvent[];
  turnoverDepartures: readonly TurnoverDepartureEvent[];
  battlesNotFought?: readonly string[];
  personnelNews?: readonly string[];
  news?: readonly string[];
  balanceNegative: boolean;
  balance: Money;
}

function DayReportDayBody({
  costs,
  healedPersonnel,
  expiredContracts,
  turnoverDepartures,
  battlesNotFought = [],
  personnelNews = [],
  news = [],
  balanceNegative,
  balance,
}: DayReportDayBodyProps): React.ReactElement {
  const hasEvents =
    healedPersonnel.length > 0 ||
    expiredContracts.length > 0 ||
    costs.total.amount > 0 ||
    turnoverDepartures.length > 0 ||
    battlesNotFought.length > 0 ||
    personnelNews.length > 0 ||
    news.length > 0;

  return (
    <>
      {!hasEvents && (
        <p className="text-text-theme-secondary text-sm">
          Nothing notable happened.
        </p>
      )}

      {costs.total.amount > 0 && (
        <div className="mb-3">
          <h4 className="text-text-theme-secondary mb-1 text-sm font-medium">
            Costs
          </h4>
          <div className="grid grid-cols-3 gap-2 text-sm">
            <div>
              <span className="text-text-theme-secondary">Salaries:</span>{' '}
              <span className="text-text-theme-primary">
                {costs.salaries.format()}
              </span>
            </div>
            <div>
              <span className="text-text-theme-secondary">Maintenance:</span>{' '}
              <span className="text-text-theme-primary">
                {costs.maintenance.format()}
              </span>
            </div>
            <div>
              <span className="text-text-theme-secondary font-medium">
                Total:
              </span>{' '}
              <span
                className={`font-medium ${balanceNegative ? 'text-red-400' : 'text-text-theme-primary'}`}
              >
                {costs.total.format()}
              </span>
            </div>
          </div>
          {balanceNegative && (
            <p className="mt-1 flex items-center gap-1 text-sm text-red-400">
              <SvgIcon
                size="inline"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </SvgIcon>
              Balance is negative: {balance.format()}
            </p>
          )}
        </div>
      )}

      {healedPersonnel.length > 0 && (
        <div className="mb-3">
          <h4 className="text-text-theme-secondary mb-1 text-sm font-medium">
            Personnel Healed
          </h4>
          <ul className="space-y-0.5 text-sm">
            {healedPersonnel.map((evt) => (
              <li key={evt.personId} className="text-text-theme-primary">
                <span className="font-medium">{evt.personName}</span>
                {evt.returnedToActive && (
                  <span className="ml-2 text-green-400">
                    — returned to active duty
                  </span>
                )}
                {evt.healedInjuries.length > 0 && !evt.returnedToActive && (
                  <span className="text-text-theme-secondary ml-2">
                    — {evt.healedInjuries.length} injury(s) healed
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <TurnoverReportPanel departures={turnoverDepartures} />

      {personnelNews.length > 0 && (
        <div className="mb-3">
          <h4 className="text-text-theme-secondary mb-1 text-sm font-medium">
            Personnel News
          </h4>
          <ul className="space-y-0.5 text-sm">
            {personnelNews.map((sentence, index) => (
              <li key={index} className="text-text-theme-primary">
                {sentence}
              </li>
            ))}
          </ul>
        </div>
      )}

      {news.length > 0 && (
        <div className="mb-3">
          <h4 className="text-text-theme-secondary mb-1 text-sm font-medium">
            News
          </h4>
          <ul className="space-y-0.5 text-sm">
            {news.map((sentence, index) => (
              <li key={index} className="text-text-theme-primary break-words">
                {sentence}
              </li>
            ))}
          </ul>
        </div>
      )}

      {battlesNotFought.length > 0 && (
        <div className="mb-3">
          <h4 className="text-text-theme-secondary mb-1 text-sm font-medium">
            Battles Not Fought
          </h4>
          <ul className="space-y-0.5 text-sm">
            {battlesNotFought.map((sentence, index) => (
              <li key={index} className="text-text-theme-primary">
                {sentence}
              </li>
            ))}
          </ul>
        </div>
      )}

      {expiredContracts.length > 0 && (
        <div>
          <h4 className="text-text-theme-secondary mb-1 text-sm font-medium">
            Contracts Completed
          </h4>
          <ul className="space-y-0.5 text-sm">
            {expiredContracts.map((evt) => (
              <li key={evt.contractId} className="text-text-theme-primary">
                <span className="font-medium">{evt.contractName}</span>
                <span className="ml-2 text-green-400">— completed</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function hasReportEvents(report: DayReport): boolean {
  return (
    report.costs.total.amount > 0 ||
    report.healedPersonnel.length > 0 ||
    report.expiredContracts.length > 0 ||
    report.turnoverDepartures.length > 0 ||
    (report.battlesNotFought?.length ?? 0) > 0 ||
    (report.personnelNews?.length ?? 0) > 0 ||
    (report.news?.length ?? 0) > 0
  );
}

export function DayReportPanel({
  reports,
  onDismiss,
}: DayReportPanelProps): React.ReactElement {
  if (reports.length === 0) {
    return <></>;
  }

  const isMultiDay = reports.length > 1;
  const costs = isMultiDay ? aggregateCosts(reports) : reports[0].costs;
  const healedPersonnel = isMultiDay
    ? collectHealedPersonnel(reports)
    : reports[0].healedPersonnel;
  const expiredContracts = isMultiDay
    ? collectExpiredContracts(reports)
    : reports[0].expiredContracts;
  const turnoverDepartures = isMultiDay
    ? collectTurnoverDepartures(reports)
    : reports[0].turnoverDepartures;
  const battlesNotFought = reports.flatMap(
    (report) => report.battlesNotFought ?? [],
  );
  const personnelNews = reports.flatMap((report) => report.personnelNews ?? []);
  const lastReport = reports[reports.length - 1];
  const balanceNegative = lastReport.campaign.finances.balance.isNegative();

  return (
    <Card className="border-l-accent mb-6 border-l-4">
      <div className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-text-theme-primary text-base font-semibold">
            {isMultiDay
              ? `Day Report — ${reports.length} days processed`
              : `Day Report — ${formatCampaignDate(reports[0].date)}`}
          </h3>
          <button
            onClick={onDismiss}
            className="text-text-theme-secondary hover:text-text-theme-primary p-1 transition-colors"
            aria-label="Dismiss report"
          >
            <SvgIcon
              size="control"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </SvgIcon>
          </button>
        </div>

        <DayReportDayBody
          costs={costs}
          healedPersonnel={healedPersonnel}
          expiredContracts={expiredContracts}
          turnoverDepartures={turnoverDepartures}
          battlesNotFought={battlesNotFought}
          personnelNews={personnelNews}
          news={reports.flatMap((report) => report.news ?? [])}
          balanceNegative={balanceNegative}
          balance={lastReport.campaign.finances.balance}
        />

        {isMultiDay && (
          <div className="mt-4">
            <h4 className="text-text-theme-secondary mb-2 text-sm font-medium">
              Per-day breakdown
            </h4>
            <div className="space-y-2">
              {reports.filter(hasReportEvents).map((report) => (
                <details
                  key={report.date.toISOString()}
                  className="border-border-theme-subtle rounded border"
                >
                  <summary className="text-text-theme-primary cursor-pointer px-3 py-2 text-sm font-medium">
                    {formatCampaignDate(report.date)}
                  </summary>
                  <div className="border-border-theme-subtle border-t px-3 py-3">
                    <DayReportDayBody
                      costs={report.costs}
                      healedPersonnel={report.healedPersonnel}
                      expiredContracts={report.expiredContracts}
                      turnoverDepartures={report.turnoverDepartures}
                      battlesNotFought={report.battlesNotFought}
                      personnelNews={report.personnelNews}
                      news={report.news}
                      balanceNegative={report.campaign.finances.balance.isNegative()}
                      balance={report.campaign.finances.balance}
                    />
                  </div>
                </details>
              ))}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
