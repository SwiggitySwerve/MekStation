/** Two moments of the timeline side by side: the money, and what lies between. */
import { useEffect, useRef } from 'react';

import type { IFinances } from '@/types/campaign/IFinances';

import { formatAuditDay } from '@/components/audit/auditEventFormatters';
import { EventCountRow } from '@/components/audit/timeline/EventTimelineItem';
import { Button, Card } from '@/components/ui';
import { LogRow } from '@/components/ui/Log';
import { KindLogRow } from '@/components/ui/LogKind';
import { campaignDateOf } from '@/hooks/audit/useEventTimeline';
import { campaignDaysBetween } from '@/lib/campaign/campaignCalendar';
import { summarizeFinancePeriod } from '@/lib/campaign/finances/financePeriodSummary';
import { formatCBills } from '@/types/campaign/Money';
import { type IBaseEvent } from '@/types/events';

const DAY_MS = 86_400_000;

/**
 * The two events in the order they happened, and how many of each type lie
 * between them.
 */
export function eventsBetween(
  a: IBaseEvent,
  b: IBaseEvent,
  history: readonly IBaseEvent[],
): {
  readonly first: IBaseEvent;
  readonly last: IBaseEvent;
  readonly between: ReadonlyMap<string, number>;
} {
  const [first, last] = a.sequence <= b.sequence ? [a, b] : [b, a];
  const between = new Map<string, number>();
  for (const { sequence, type } of history)
    if (sequence > first.sequence && sequence < last.sequence)
      between.set(type, (between.get(type) ?? 0) + 1);
  return { first, last, between };
}

export function EventComparison({
  a,
  b,
  history,
  finances,
  onClose,
}: {
  readonly a: IBaseEvent;
  readonly b: IBaseEvent;
  readonly history: readonly IBaseEvent[];
  /** The ledger of the open campaign. */
  readonly finances?: Pick<IFinances, 'balance' | 'transactions'>;
  readonly onClose: () => void;
}): React.ReactElement {
  // It opens above the list the player picked from: bring them to it.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [a.id, b.id]);
  const { first, last, between } = eventsBetween(a, b, history);
  const [from, to] = [first, last].map((event) => campaignDateOf(event));
  const day = (event: IBaseEvent) =>
    formatAuditDay(campaignDateOf(event) ?? event.timestamp);
  // A campaign keeps its balance by the day: both are read at the day's end.
  const money =
    finances &&
    from &&
    to &&
    from <= to &&
    summarizeFinancePeriod(finances, {
      from: new Date(Date.parse(from) + DAY_MS),
      to: new Date(to),
    });
  return (
    <Card className="mb-4" data-testid="event-comparison">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2
          ref={heading}
          tabIndex={-1}
          className="text-text-theme-primary font-semibold outline-none"
        >
          {day(first)} to {day(last)}
        </h2>
        <Button variant="ghost" onClick={onClose}>
          Close Comparison
        </Button>
      </div>
      <div className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
        {money && (
          <div>
            <LogRow
              text="Days Between"
              title="Days Between"
              result={String(
                campaignDaysBetween(new Date(from!), new Date(to!)),
              )}
            />
            <KindLogRow
              kind="balance"
              text="Then"
              title="Balance Then"
              result={formatCBills(money.openingBalance.amount)}
            />
            <KindLogRow
              kind="balance"
              text="Later"
              title="Balance Later"
              result={formatCBills(money.closingBalance.amount)}
            />
            <KindLogRow
              kind="moneyIn"
              word="Money In"
              result={formatCBills(
                money.income.add(money.loansReceived).amount,
              )}
            />
            <KindLogRow
              kind="moneyOut"
              word="Money Out"
              result={formatCBills(money.costs.add(money.loanPayments).amount)}
            />
          </div>
        )}
        <div>
          <LogRow
            text="Events Between"
            title="Events Between"
            result={String(
              [...between.values()].reduce((sum, one) => sum + one, 0),
            )}
          />
          {[...between].map(([type, count]) => (
            <EventCountRow key={type} type={type} count={count} />
          ))}
        </div>
      </div>
    </Card>
  );
}
