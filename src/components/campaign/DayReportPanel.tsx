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
import {
  type IWarNewsLine,
  warNews,
  worldsChanged,
} from '@/lib/campaign/warNews';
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

/** How many lines of several days' war news stand in the total. */
const SUMMARY_LINES = 5;
const NOTHING_NEAR = 'No world near you changed hands.';

/** One sentence of news; war news also says whom it concerns. */
interface INewsLine {
  readonly text: string;
  readonly concerns?: IWarNewsLine['concerns'];
  /** Said where the line stands outside its day. */
  readonly date?: string;
}

/**
 * What the total of several days says of their war news: the lines about the
 * company and its neighbourhood with their dates, oldest first, five at most,
 * then how many more there are. News from far away alone is one line.
 */
function summaryNews(
  days: readonly { date: Date; war: readonly IWarNewsLine[] }[],
): readonly INewsLine[] {
  const mine = days.flatMap(({ date, war }) =>
    war
      .filter(({ concerns }) => concerns !== 'far')
      .map((line) => ({ ...line, date: formatCampaignDate(date) })),
  );
  if (!mine.length)
    return days.some(({ war }) => war.length) ? [{ text: NOTHING_NEAR }] : [];
  const more = mine.length - SUMMARY_LINES;
  return more > 0
    ? [
        ...mine.slice(0, SUMMARY_LINES),
        { text: `And ${more} more under the days below.` },
      ]
    : mine;
}

/** What a closed day says beside its date of the worlds that changed hands. */
function changedWords({ all, near }: { all: number; near: number }): string {
  if (!all) return '';
  const count = near || all;
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'world' : 'worlds'}${near ? ' near you' : ''} changed hands`;
}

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

/** A sentence as a log shows it, standard words replaced by their icons. */
function Words({
  kind,
  sentence,
}: {
  readonly kind: LogKind;
  readonly sentence: string;
}): React.ReactElement {
  const readable = useReadableMessage();
  return (
    <span>
      <CampaignLogWords
        parts={campaignLogLine('personnel', readable(sentence)).parts}
        rowKind={kind}
      />
    </span>
  );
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
          text={<Words kind={kind} sentence={sentence} />}
        />
      ))}
    </>
  );
}

/**
 * The news, the icon of each at the first line of its text. A world of the
 * company's own has its own sign and stands in bold.
 */
function NewsRows({
  news,
}: {
  readonly news: readonly INewsLine[];
}): React.ReactElement {
  return (
    <>
      {news.map(({ text, concerns, date }, index) => {
        const kind = concerns === 'you' ? 'yourWorld' : 'news';
        return (
          <KindLogRow
            key={index}
            kind={kind}
            // One row's line is centred; in it everything starts at the top.
            className={`flex-wrap content-center *:self-start ${kind === 'yourWorld' ? 'font-semibold' : ''}`}
            text={<Words kind={kind} sentence={text} />}
            result={date}
          />
        );
      })}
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
  news?: readonly INewsLine[];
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
    news: news.map(({ text }) => text),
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
      <NewsRows news={news} />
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
  reports,
  onDismiss,
}: DayReportPanelProps): React.ReactElement {
  const { map } = useStarMap(reports.length > 0);
  const days = useMemo(
    () =>
      reports.map((report) => {
        const { date, campaign } = report;
        const war = typeof map === 'string' ? [] : warNews(map, date, campaign);
        const changed =
          typeof map === 'string'
            ? ''
            : changedWords(worldsChanged(map, date, campaign));
        const saved: readonly INewsLine[] = (report.news ?? []).map((text) => ({
          text,
        }));
        return { report, date, war, changed, news: [...saved, ...war] };
      }),
    [map, reports],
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
  // One day has no rows below, so its total says all of its news.
  const news = !isMultiDay
    ? days.flatMap((day) => day.news)
    : [
        ...reports.flatMap((report) =>
          (report.news ?? []).map((text) => ({ text })),
        ),
        ...summaryNews(days),
      ];
  const lastReport = reports[reports.length - 1];
  const balanceNegative = lastReport.campaign.finances.balance.isNegative();

  return (
    <Card className="border-l-accent mb-6 border-l-4">
      <div className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-text-theme-primary text-card">
            {isMultiDay
              ? `Day Report — ${reports.length} Days Processed`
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
              Per-Day Breakdown
            </h4>
            <div className="divide-edge-box divide-y">
              {days
                .filter(({ report, news }) =>
                  hasReportEvents({
                    ...report,
                    news: news.map(({ text }) => text),
                  }),
                )
                .map(({ report, changed, news }) => (
                  <details key={report.date.toISOString()}>
                    <summary className="text-text-theme-primary min-h-11 cursor-pointer py-3 text-xs leading-5 font-semibold">
                      {formatCampaignDate(report.date)}
                      {changed && (
                        <span className="text-text-theme-secondary ml-3 font-normal">
                          {changed}
                        </span>
                      )}
                    </summary>
                    <div className="pb-2">
                      <DayReportDayBody
                        costs={report.costs}
                        healedPersonnel={report.healedPersonnel}
                        expiredContracts={report.expiredContracts}
                        turnoverDepartures={report.turnoverDepartures}
                        battlesNotFought={report.battlesNotFought}
                        personnelNews={report.personnelNews}
                        news={news}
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
