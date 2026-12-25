/**
 * Wording for the server's recovery quotes. Nothing here prices, dates or
 * judges an order; every figure is read from the quote as sent.
 */
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';
import type {
  ISoloRecoveryQuote,
  ISoloRecoveryStock,
} from '@/types/campaign/SoloRecovery';

import { formatCBills } from '@/types/campaign/Money';

import { pilotNameFor } from '../deployment/soloDeploymentModel';

const RECOVERY_KIND_LABEL: Readonly<
  Record<ISoloRecoveryQuote['kind'], string>
> = Object.freeze({
  repair: 'Repairs',
  reload: 'Reloads',
  service: 'Service',
  care: 'Medical care',
  practice: 'Practice',
  train: 'Training',
  rest: 'Rest',
});

export interface IRecoveryGroup {
  readonly label: string;
  readonly quotes: readonly ISoloRecoveryQuote[];
}

/** Groups quotes by category, keeping the server's order within and across. */
export function groupRecoveryQuotes(
  quotes: readonly ISoloRecoveryQuote[],
): readonly IRecoveryGroup[] {
  const groups = new Map<ISoloRecoveryQuote['kind'], ISoloRecoveryQuote[]>();
  for (const quote of quotes) {
    const group = groups.get(quote.kind);
    if (group) group.push(quote);
    else groups.set(quote.kind, [quote]);
  }
  return [...groups].map(([kind, members]) => ({
    label: RECOVERY_KIND_LABEL[kind],
    quotes: members,
  }));
}

/** A company can own multiple copies with the same display name. */
export function recoveryUnitSuffix(
  desk: ISoloOperationDesk,
  unitId?: string,
): string {
  if (!unitId) return '';
  const unit = desk.units.find((row) => row.unit.unitId === unitId)?.unit;
  if (!unit) return '';
  const copies = desk.units.filter(
    (row) => row.unit.unitName === unit.unitName,
  );
  if (copies.length < 2) return '';
  const number = copies.findIndex((row) => row.unit.unitId === unitId) + 1;
  return ` #${number} · ${pilotNameFor(desk, unit.pilotId)}`;
}

export function recoveryOptionLabel(
  desk: ISoloOperationDesk,
  quote: ISoloRecoveryQuote,
): string {
  const title = quote.title + recoveryUnitSuffix(desk, quote.unitId);
  return quote.blocked ? `${title} (unavailable)` : title;
}

export function daysLabel(days: number): string {
  if (days === 0) return 'No time passes';
  return days === 1 ? '1 day' : `${days} days`;
}

export function costLabel(cost: number): string {
  return cost > 0 ? formatCBills(cost) : 'No charge';
}

/** Calendar day of a server ISO date, shown the way the desk subtitle shows it. */
export function dayOf(iso: string): string {
  return iso.slice(0, 10);
}

/** Orders whose saved title puts the person elsewhere, as "What · Who". */
const ORDER_TITLES: readonly (readonly [RegExp, string])[] = [
  [/^Rest for (?:one day|\d+ days)$/, 'Rest'],
  [/^(Clinic care|Simulator practice) for (.+)$/, '$1 · $2'],
  [/^(.+) · \d+ days of practice for (.+)$/, 'Practice for $2 · $1'],
  [/^(Train) (.+) in (.+)$/, '$1 $3 · $2'],
];

/** A receipt's title and its length, which the title does not repeat. */
export function orderHeading(description: string): {
  readonly title: string;
  readonly days: string;
} {
  const [, title = description, days = ''] =
    /^(.+) · (\d+ days?)$/.exec(description) ?? [];
  const known = ORDER_TITLES.find(([words]) => words.test(title));
  return { title: known ? title.replace(...known) : title, days };
}

/** A receipt's notes, one for each thing that happened, with its day. */
export function orderResults(
  notes: readonly string[],
): readonly { readonly day?: string; readonly text: string }[] {
  return notes.flatMap((note) => {
    const [, day, said = note] =
      /^(\d{4}-\d{2}-\d{2}): ([\s\S]*)$/.exec(note) ?? [];
    // One maintenance check can say several things in one note.
    return said
      .split(
        /(?<=\.) (?=(?:Maintenance (?:raised|lowered) the quality of|A bad maintenance check damaged) )/,
      )
      .map((text) => ({ day, text }));
  });
}

/** The confirm button names what the player gives up: money, time or both. */
export function recoveryActionLabel(quote: ISoloRecoveryQuote): string {
  if (quote.training) {
    return `Spend ${formatCBills(quote.cost)}, ${quote.training.xpCost} XP and ${daysLabel(quote.days)}`;
  }
  const pay = quote.cost > 0 ? `Pay ${formatCBills(quote.cost)}` : '';
  const spend = quote.days > 0 ? `spend ${daysLabel(quote.days)}` : '';
  if (pay && spend) return `${pay} and ${spend}`;
  if (pay) return pay;
  if (spend) return `Spend ${daysLabel(quote.days)}`;
  return 'Confirm order';
}

export function stockLine(stock: ISoloRecoveryStock): string {
  const use = `Use ${stock.use} of ${stock.available} on hand`;
  const buy =
    stock.buy > 0
      ? `Buy ${stock.buy} · ${formatCBills(stock.cost)}`
      : 'No purchase';
  return `${use} · ${buy}`;
}
