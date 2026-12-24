/**
 * The one path from a day's events to the activity log: an event with a
 * description becomes one entry. A new day processor needs nothing here
 * unless its event is routine, or the day commit already writes its own entry.
 */

import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { ActivityLogCategory } from '@/types/campaign/ActivityLog';

import type { CampaignStore } from './useCampaignStore.types';

/** Event types the day commit logs with its own entries. */
const LOGGED_ELSEWHERE: ReadonlySet<string> = new Set([
  'healing',
  'contract_expired',
  'contract_installment',
  'contract_payment',
  'contract_closed',
  'daily_costs',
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
]);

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

/**
 * The events of a day that become entries, each with its entry's id. Ids come
 * from the campaign, the day and the event's own words.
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
    const key = `${type}-${description}`;
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    const when = STANDING.has(type) ? 'standing' : dayId;
    yield [event, `act-day-${campaignId}-${when}-${key}-${nth}`];
  }
}

/**
 * For an event that another of the same day brought, the id of that other
 * entry, read from the match and contract the events carry:
 * - a line naming a match follows from that battle's own line;
 * - a contract's final payment and standing change follow from its fulfilled
 *   line, and failing that the standing change from `ended`, the entry that
 *   closed or expired the contract.
 */
export function dayEventCauses(
  events: readonly IDayEvent[],
  campaignId: string,
  dayId: string,
  ended: ReadonlyMap<unknown, string> = new Map(),
): (event: IDayEvent) => string | undefined {
  const battles = new Map<unknown, string>();
  const fulfilled = new Map<unknown, string>();
  for (const [{ type, data }, id] of loggedEvents(events, campaignId, dayId)) {
    if (type === 'post_battle_applied') battles.set(data?.matchId, id);
    if (type === 'contract_fulfilled') fulfilled.set(data?.contractId, id);
  }
  return ({ type, data }) => {
    if (type === 'contract_payment') return fulfilled.get(data?.contractId);
    if (type === 'faction_standing_changed') {
      return fulfilled.get(data?.contractId) ?? ended.get(data?.contractId);
    }
    return type === 'post_battle_applied' || data?.matchId === undefined
      ? undefined
      : battles.get(data.matchId);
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
    append({
      id,
      ...(causedBy && { causedBy }),
      category:
        CATEGORY_BY_TYPE.find(([pattern]) => pattern.test(type))?.[1] ??
        'personnel',
      timestamp: day.timestamp,
      campaignDay: day.campaignDay,
      message: named(event, units),
      payload: { event: 'day-event', dayEventType: type, severity },
    });
  }
}
