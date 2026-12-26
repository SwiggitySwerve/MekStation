/**
 * The one path from a day's events to the activity log: an event with a
 * description becomes one entry. A new day processor needs nothing here
 * unless its event is routine, or the day commit already writes its own entry.
 */

import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type {
  ActivityLogCategory,
  IActivityAbout,
} from '@/types/campaign/ActivityLog';

import { INSTALLMENT_PAYMENT } from '@/lib/campaign/contracts/contractPaymentIds';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { formatCBills } from '@/types/campaign/Money';

import type { CampaignStore } from './useCampaignStore.types';

import { installmentEntryId } from './contractPaymentActivity';

/** Event types the day commit logs with its own entries. */
const LOGGED_ELSEWHERE: ReadonlySet<string> = new Set([
  'healing',
  'contract_expired',
  'contract_installment',
  'contract_payment',
  'contract_closed',
  'daily_costs',
]);

/** Bills the day's cost line names with their amounts. */
const IN_DAY_COSTS: ReadonlySet<unknown> = new Set([
  TransactionType.Salary,
  TransactionType.Maintenance,
]);

/** Daily work ticking along and markets restocking: nothing has happened. */
const ROUTINE: ReadonlySet<string> = new Set([
  'repair_progress',
  'refit-progressed',
  'market_refresh',
]);

/** Conditions re-reported every day they last: one entry, moved to the latest day. */
const STANDING: ReadonlySet<string> = new Set([
  'repair_blocked',
  'refit-conflict',
  'post_battle_apply_failed',
  'loan_missed',
]);

const BATTLE_APPLIED = 'post_battle_applied';

/** First match on the event type picks the log tab. */
const CATEGORY_BY_TYPE: readonly (readonly [
  RegExp,
  Exclude<ActivityLogCategory, 'travel'>,
])[] = [
  [/medical|heal/, 'medical'],
  [/repair|refit|maintenance/, 'technical'],
  [/battle|scenario|morale|reinforcement/, 'battle'],
  [/acquisition|restock|purchase|sale|salvage/, 'acquisitions'],
  [/transaction|financ|loan|contract|cost|payment/, 'finances'],
];

function named(
  { description, data }: IDayEvent,
  units: readonly { readonly unitId: string; readonly unitName: string }[],
): string {
  const unit = units.find(({ unitId }) => unitId === data?.unitId);
  return unit
    ? description.replaceAll(unit.unitId, unit.unitName)
    : description;
}

/** The person, unit and battle an event names. */
function aboutOf(data: IDayEvent['data']): IActivityAbout | undefined {
  const text = (value: unknown) =>
    typeof value === 'string' && value ? value : undefined;
  const pilotId = text(data?.pilotId) ?? text(data?.personId);
  const unitId = text(data?.unitId);
  const matchId = text(data?.matchId);
  return pilotId || unitId || matchId
    ? {
        ...(pilotId && { pilotId }),
        ...(unitId && { unitId }),
        ...(matchId && { matchId }),
      }
    : undefined;
}

/** What was paid to somebody who left, or nothing. */
function leavingPay({ type, data }: IDayEvent): number {
  return type === 'turnover_departure' ? Number(data?.payout ?? 0) : 0;
}

/** The id of a battle's own line, the same whoever writes it and when. */
const battleEntryId = (campaignId: string, matchId: unknown): string =>
  `act-battle-${campaignId}-${String(matchId)}`;

/**
 * The events of a day that become entries, each with its entry's id. Ids come
 * from the campaign, the day, the battle if there is one, and the event's own
 * words.
 */
function* loggedEvents(
  events: readonly IDayEvent[],
  campaignId: string,
  dayId: string,
): Generator<readonly [IDayEvent, string]> {
  const seen = new Map<string, number>();
  for (const event of events) {
    const { type, description } = event;
    if (!description || LOGGED_ELSEWHERE.has(type) || ROUTINE.has(type)) {
      continue;
    }
    if (type === 'transaction' && IN_DAY_COSTS.has(event.data?.transactionType))
      continue;
    const matchId = event.data?.matchId;
    if (type === BATTLE_APPLIED && matchId !== undefined) {
      yield [event, battleEntryId(campaignId, matchId)];
      continue;
    }
    // The number of repairs that wait changes; the line about them is one.
    const words = type === 'repair_blocked' ? event.data?.unitId : undefined;
    const key = [type, matchId, words ?? description].filter(Boolean).join('-');
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    // One line a unit, however many of its repairs wait.
    if (nth > 0 && type === 'repair_blocked') continue;
    const when = STANDING.has(type) ? 'standing' : dayId;
    yield [event, `act-day-${campaignId}-${when}-${key}-${nth}`];
  }
}

/**
 * For an event that another one brought, the id of that other
 * entry, read from the match and contract the events carry:
 * - a line naming a match follows from that battle's own line, which can be
 *   of an earlier day;
 * - a contract's final payment, standing change and follow-up offer follow from
 *   its fulfilled line, and failing that the last two from `ended`, the entry that
 *   closed or expired the contract;
 * - profit shares follow from the payment that is shared out.
 */
export function dayEventCauses(
  events: readonly IDayEvent[],
  campaignId: string,
  dayId: string,
  ended: ReadonlyMap<unknown, string> = new Map(),
): (event: IDayEvent) => string | undefined {
  const fulfilled = new Map<unknown, string>();
  for (const [{ type, data }, id] of loggedEvents(events, campaignId, dayId)) {
    if (type === 'contract_fulfilled') fulfilled.set(data?.contractId, id);
  }
  return ({ type, data }) => {
    if (type === 'contract_payment') return fulfilled.get(data?.contractId);
    if (typeof data?.paymentId === 'string') {
      const installment = data.paymentId.split(INSTALLMENT_PAYMENT)[1];
      return installment
        ? installmentEntryId(campaignId, installment)
        : ended.get(data.contractId);
    }
    if (type === 'faction_standing_changed' || type === 'contract_follow_up') {
      return fulfilled.get(data?.contractId) ?? ended.get(data?.contractId);
    }
    return type === BATTLE_APPLIED || data?.matchId === undefined
      ? undefined
      : battleEntryId(campaignId, data.matchId);
  };
}

/**
 * Append one entry per noteworthy event of a day. Running the day again
 * replaces, as the ids stay the same.
 */
export function appendDayEventActivityEntries(
  append: CampaignStore['appendActivityLogEntry'],
  events: readonly IDayEvent[],
  day: {
    readonly campaignId: string;
    readonly campaignDay: number;
    readonly dayId: string;
    readonly timestamp: string;
  },
  /** Day steps know a unit by its id only; the log calls it by its name. */
  units: readonly { readonly unitId: string; readonly unitName: string }[] = [],
  causeOf: (event: IDayEvent) => string | undefined = () => undefined,
): void {
  for (const [event, id] of loggedEvents(events, day.campaignId, day.dayId)) {
    const { type, severity } = event;
    const causedBy = causeOf(event);
    const about = aboutOf(event.data);
    append({
      id,
      ...(causedBy && { causedBy }),
      ...(about && { about }),
      category:
        CATEGORY_BY_TYPE.find(([pattern]) => pattern.test(type))?.[1] ??
        'personnel',
      timestamp: day.timestamp,
      campaignDay: day.campaignDay,
      message: named(event, units),
      payload: { event: 'day-event', dayEventType: type, severity },
    });
    const paid = leavingPay(event);
    if (paid > 0)
      append({
        id: `${id}-payout`,
        causedBy: id,
        ...(about && { about }),
        category: 'finances',
        timestamp: day.timestamp,
        campaignDay: day.campaignDay,
        message: `Paid ${formatCBills(paid)} to ${String(event.data?.personName)} on leaving`,
        payload: {
          event: 'spend',
          amount: -paid,
          currency: 'C-bills',
        },
      });
  }
}
