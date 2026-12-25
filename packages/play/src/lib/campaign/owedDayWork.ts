/**
 * Days whose clock has moved but whose work has not been done.
 *
 * The co-op host's own day advance saves the date with the day's work. An
 * AdvanceDay command (a guest's proposal the host approved, or an older
 * version of this page) commits the date alone; the work (costs, healing,
 * repairs, deliveries) is computed in the host's browser and saved after it.
 * Everything that moves the date from the campaign log, on the
 * saved record or in the host's browser, records the day it left here, and
 * the save that carries the day's work leaves the list without it. So a lost
 * reply, a reload or a failed save cannot lose a day, and no day runs twice.
 */

import { addCampaignDays, campaignDaysBetween } from './campaignCalendar';

const isSameDay = (left: Date, right: Date): boolean =>
  campaignDaysBetween(left, right) === 0 &&
  campaignDaysBetween(right, left) === 0;

/** Whether `owed` (ISO dates) names the calendar day of `day`. */
export function owesDayWork(
  owed: readonly string[] | undefined,
  day: Date,
): boolean {
  return (owed ?? []).some((date) => isSameDay(new Date(date), day));
}

/**
 * `owed` with every day the clock leaves going from `from` to `to`, each
 * once, oldest first. A clock that does not move forward adds nothing.
 */
export function withOwedDayWork(
  owed: readonly string[] | undefined,
  from: Date,
  to: Date,
): readonly string[] | undefined {
  const added = Array.from(
    { length: campaignDaysBetween(from, to) },
    (_, index) => addCampaignDays(from, index),
  ).filter((day) => !owesDayWork(owed, day));
  if (added.length === 0) return owed;
  return [...(owed ?? []), ...added.map((day) => day.toISOString())].sort();
}
