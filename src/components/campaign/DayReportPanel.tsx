import { Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';
import {
  KindLogRow,
  KindSign,
  type LogKind,
  LogMoney,
} from '@/components/ui/LogKind';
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

/**
 * One entry per person over several days: every injury healed, and whether the
 * latest of their events put them back on duty.
 */
function collectHealedPersonnel(reports: DayReport[]): HealedPersonEvent[] {
  const people = new Map<string, HealedPersonEvent>();

  for (const evt of reports.flatMap((report) => report.healedPersonnel)) {
    const earlier = people.get(evt.personId)?.healedInjuries ?? [];
    people.set(evt.personId, {
      ...evt,
      healedInjuries: [...earlier, ...evt.healedInjuries],
    });
  }

  return Array.from(people.values());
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

function Sentences({
  kind,
  sentences,
}: {
  readonly kind: LogKind;
  readonly sentences: readonly string[];
}): React.ReactElement {
  return (
    <>
      {sentences.map((sentence, index) => (
        <KindLogRow
          key={index}
          kind={kind}
          text={
            <span>
              <LogMoney text={sentence} />
            </span>
          }
        />
      ))}
    </>
  );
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
        <KindLogRow
          kind="moneyOut"
          word="Costs"
          text={
            <span className="inline-flex flex-wrap gap-x-3">
              <span>
                <KindSign kind="salary" word="Salaries:" />{' '}
                <LogMoney text={costs.salaries.format()} />
              </span>
              <span>
                <KindSign kind="maintenance" word="Maintenance:" />{' '}
                <LogMoney text={costs.maintenance.format()} />
              </span>
            </span>
          }
          result={
            <span
              className={`font-semibold ${balanceNegative ? 'text-red-400' : ''}`}
            >
              <span className="sr-only">Total: </span>
              <LogMoney text={costs.total.format()} />
            </span>
          }
        />
      )}
      {costs.total.amount > 0 && balanceNegative && (
        <KindLogRow
          kind="warning"
          text={<KindSign kind="balance" word="Balance is negative" />}
          result={
            <span className="text-red-400">
              <LogMoney text={balance.format()} />
            </span>
          }
        />
      )}
      {healedPersonnel.map((evt) => (
        <KindLogRow
          key={evt.personId}
          kind="healed"
          text={<span className="font-semibold">{evt.personName}</span>}
          result={
            evt.returnedToActive ? (
              <span title="Returned to Active Duty">
                <LogSign
                  icon="check-circle"
                  word="returned to active duty"
                  className="text-emerald-400"
                />
              </span>
            ) : (
              evt.healedInjuries.length > 0 && (
                <span title="Injuries Healed">
                  {evt.healedInjuries.length}{' '}
                  <LogSign icon="wound" word="injuries healed" />
                </span>
              )
            )
          }
        />
      ))}
      <TurnoverReportPanel departures={turnoverDepartures} />
      <Sentences kind="person" sentences={personnelNews} />
      <Sentences kind="news" sentences={news} />
      <Sentences kind="notFought" sentences={battlesNotFought} />
      {expiredContracts.map((evt) => (
        <KindLogRow
          key={evt.contractId}
          kind="contract"
          text={<span className="font-semibold">{evt.contractName}</span>}
          result={
            <span title="Completed">
              <LogSign
                icon="check"
                word="completed"
                className="text-emerald-400"
              />
            </span>
          }
        />
      ))}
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
            <AppIcon name="close" />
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
                  <summary className="text-text-theme-primary cursor-pointer px-2 py-1 text-xs font-semibold pointer-coarse:py-3">
                    {formatCampaignDate(report.date)}
                  </summary>
                  <div className="border-border-theme-subtle border-t p-1">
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
