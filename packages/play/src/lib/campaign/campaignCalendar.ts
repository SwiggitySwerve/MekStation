/**
 * Campaign calendar arithmetic (#1340).
 *
 * A campaign date is a GAME calendar date, saved as an instant: its date is
 * the UTC date of that instant. Saves, contract deadlines and the 1st-of-month
 * rules all read it that way, so the arithmetic and the display do too. Local
 * date methods make the game calendar depend on the player's time zone: west
 * of UTC a midnight date shows as the day before, and a daylight-saving change
 * moves the instant by an hour, which can move its UTC date by a day.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** The next campaign day, at the same time of day. */
export function nextCampaignDay(date: Date): Date {
  return addCampaignDays(date, 1);
}

/** `count` calendar days later, at the same time of day. */
export function addCampaignDays(date: Date, count: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + count);
  return next;
}

/**
 * `count` calendar months later, on the same day of the month or the target
 * month's last day when it is shorter (31 January + 1 is 28 February).
 */
export function addCampaignMonths(date: Date, count: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + count);
  const lastDay = new Date(next.getTime());
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  next.setUTCDate(Math.min(date.getUTCDate(), lastDay.getUTCDate()));
  return next;
}

/** Date boundaries crossed between two campaign dates, never negative. */
export function campaignDaysBetween(from: Date, to: Date): number {
  return Math.max(0, campaignDayNumber(to) - campaignDayNumber(from));
}

/**
 * A writer of UTC dates that sets its format up once, on the first date.
 * `toLocaleDateString` with options sets it up again for every date, which
 * takes most of the time of a long list.
 */
export function utcDateWriter(
  locale: string | undefined,
  options?: Intl.DateTimeFormatOptions,
): (date: Date | string) => string {
  let format: Intl.DateTimeFormat | undefined;
  return (date) => {
    const instant = new Date(date);
    // `format` throws on an unreadable date; the page says "Invalid Date".
    if (Number.isNaN(instant.getTime())) return String(instant);
    format ??= new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
    return format.format(instant);
  };
}

/**
 * The campaign date in the reader's own date format: the one way a campaign
 * page writes a date. A saved date is text, with or without its time.
 */
export const formatCampaignDate = utcDateWriter(undefined);

/** A sentence the server wrote, its YYYY-MM-DD dates as the reader writes them. */
export const withCampaignDates = (text: string): string =>
  text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, formatCampaignDate);

function campaignDayNumber(date: Date): number {
  return Math.floor(date.getTime() / MS_PER_DAY);
}
