import { useMemo } from 'react';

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
} from '@/lib/campaign/dayReportTypes';
import { warNews } from '@/lib/campaign/warNews';
import {
  displayTransactionType,
  TransactionType,
} from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { campaignLogLine } from './campaignLogLine';
import { CampaignLogWords, useReadableMessage } from './CampaignLogRow';
import { TRANSACTION_KINDS } from './transactionKinds';
import { TurnoverReportPanel } from './TurnoverReportPanel';
import { useStarMap } from './useStarMap';

/** Past this many lines of news, war news is listed under its days only. */
const SUMMARY_NEWS_LINES = 15;
const WAR_NEWS_BELOW = 'War news is listed under each day.';

interface DayReportPanelProps {
  reports: DayReport[];
  onDismiss: () => void;
}

type ShownCosts = Omit<DailyCostBreakdown, 'personnelCount' | 'unitCount'>;

function aggregateCosts(reports: DayReport[]): ShownCosts {
  let salariesTotal = 0;
  let maintenanceTotal = 0;
  let loanRepaymentTotal = 0;
  const bills = new Map<TransactionType, Money>();

  for (const report of reports) {
    salariesTotal += report.costs.salaries.amount;
    maintenanceTotal += report.costs.maintenance.amount;
    loanRepaymentTotal += report.costs.loanRepayment.amount;
    for (const { type, amount } of report.costs.otherBills ?? [])
      bills.set(type, (bills.get(type) ?? Money.ZERO).add(amount));
  }

  const otherBills = Array.from(bills, ([type, amount]) => ({ type, amount }));
  return {
    otherBills,
    salaries: new Money(salariesTotal),
    maintenance: new Money(maintenanceTotal),
    loanRepayment: new Money(loanRepaymentTotal),
    total: otherBills.reduce(
      (sum, { amount }) => sum.add(amount),
      new Money(salariesTotal + maintenanceTotal + loanRepaymentTotal),
    ),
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

/** The first of each, by its key. */
function firstBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(key(item))) return false;
    seen.add(key(item));
    return true;
  });
}

function Sentences({
  kind,
  sentences,
}: {
  readonly kind: LogKind;
  readonly sentences: readonly string[];
}): React.ReactElement {
  const readable = useReadableMessage();
  return (
    <>
      {sentences.map((sentence, index) => (
        <KindLogRow
          key={index}
          kind={kind}
          text={
            <span>
              <CampaignLogWords
                parts={campaignLogLine('personnel', readable(sentence)).parts}
                rowKind={kind}
              />
            </span>
          }
        />
      ))}
    </>
  );
}

interface DayReportDayBodyProps {
  costs: ShownCosts;
  healedPersonnel: readonly HealedPersonEvent[];
  expiredContracts: readonly ExpiredContractEvent[];
  turnoverDepartures: readonly TurnoverDepartureEvent[];
  battlesNotFought?: readonly string[];
  personnelNews?: readonly string[];
  news?: readonly string[];
  balanceNegative: boolean;
  balance: Money;
}

/** Each bill that was paid, with the word its icon stands for. */
function billsOf(costs: ShownCosts): readonly {
  readonly type: TransactionType;
  readonly word?: string;
  readonly amount: Money;
}[] {
  return [
    {
      type: TransactionType.Salary,
      word: 'Salaries',
      amount: costs.salaries,
    },
    { type: TransactionType.Maintenance, amount: costs.maintenance },
    { type: TransactionType.LoanPayment, amount: costs.loanRepayment },
    ...(costs.otherBills ?? []),
  ].filter(({ amount }) => !amount.isZero());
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
  const hasEvents = hasReportEvents({
    costs,
    healedPersonnel,
    expiredContracts,
    turnoverDepartures,
    battlesNotFought,
    personnelNews,
    news,
  });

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
              {billsOf(costs).map(({ type, word, amount }) => (
                <span key={type}>
                  <KindSign
                    kind={TRANSACTION_KINDS[type]}
                    word={`${word ?? displayTransactionType(type)}:`}
                  />{' '}
                  <LogMoney text={amount.format()} />
                </span>
              ))}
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

type ReportEvents = { readonly costs: ShownCosts } & Pick<
  DayReport,
  | 'healedPersonnel'
  | 'expiredContracts'
  | 'turnoverDepartures'
  | 'battlesNotFought'
  | 'personnelNews'
  | 'news'
>;

function hasReportEvents(report: ReportEvents): boolean {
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

/**
 * What the days brought. War news is worked out here, from the star map and
 * each day's own campaign, and never saved: until the map is there, or if it
 * cannot be fetched, a report shows without it.
 */
export function DayReportPanel({
  reports: saved,
  onDismiss,
}: DayReportPanelProps): React.ReactElement {
  const { map } = useStarMap(saved.length > 0);
  const reports = useMemo(
    () =>
      typeof map === 'string'
        ? saved
        : saved.map((report) => ({
            ...report,
            news: [
              ...(report.news ?? []),
              ...warNews(map, report.date, report.campaign),
            ],
          })),
    [map, saved],
  );
  if (reports.length === 0) {
    return <></>;
  }

  const isMultiDay = reports.length > 1;
  const costs = aggregateCosts(reports);
  const healedPersonnel = collectHealedPersonnel(reports);
  const expiredContracts = firstBy(
    reports.flatMap((report) => report.expiredContracts),
    (event) => event.contractId,
  );
  const turnoverDepartures = firstBy(
    reports.flatMap((report) => report.turnoverDepartures),
    (event) => event.personId,
  );
  const battlesNotFought = reports.flatMap(
    (report) => report.battlesNotFought ?? [],
  );
  const personnelNews = reports.flatMap((report) => report.personnelNews ?? []);
  const allNews = reports.flatMap((report) => report.news ?? []);
  // One day has no rows below, so its news always stays.
  const news =
    isMultiDay && allNews.length > SUMMARY_NEWS_LINES
      ? [...saved.flatMap((report) => report.news ?? []), WAR_NEWS_BELOW]
      : allNews;
  const lastReport = reports[reports.length - 1];
  const balanceNegative = lastReport.campaign.finances.balance.isNegative();

  return (
    <Card className="border-l-accent mb-6 border-l-4">
      <div className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-text-theme-primary text-card">
            {isMultiDay
              ? `Day Report — ${reports.length} days processed`
              : `Day Report — ${formatCampaignDate(reports[0].date)}`}
          </h3>
          <button
            onClick={onDismiss}
            className="text-text-theme-secondary hover:text-text-theme-primary flex items-center justify-center p-1 transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11"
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
          news={news}
          balanceNegative={balanceNegative}
          balance={lastReport.campaign.finances.balance}
        />

        {isMultiDay && (
          <div className="mt-4">
            <h4 className="text-text-theme-secondary mb-2 text-sm font-semibold">
              Per-day breakdown
            </h4>
            <div className="divide-edge-box divide-y">
              {reports.filter(hasReportEvents).map((report) => (
                <details key={report.date.toISOString()}>
                  <summary className="text-text-theme-primary cursor-pointer py-2 text-xs font-semibold pointer-coarse:py-3">
                    {formatCampaignDate(report.date)}
                  </summary>
                  <div className="pb-2">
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
