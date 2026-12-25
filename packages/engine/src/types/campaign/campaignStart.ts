/** The date a new campaign may begin on. Loaded campaigns are not judged. */
import { getEraForYear } from '@/types/temporal/Era';

import { CampaignType } from './CampaignType';

/** As text, `YYYY-MM-DD`, the way a date field holds it. */
export const DEFAULT_CAMPAIGN_START = '3025-01-01';

/**
 * The first year of the creation page's Atlas; the page lists only the designs
 * that exist on the chosen date. The star map begins in 2750.
 */
const FIRST_YEAR = 2755;
/** The last year in which the star map's data records a change. */
const LAST_YEAR = 3152;

export const EARLIEST_CAMPAIGN_START = `${FIRST_YEAR}-01-01`;
export const LATEST_CAMPAIGN_START = `${LAST_YEAR}-12-31`;

/** When the kind of force exists: `yearsActive` of CW.yml and CS.yml (mm-data 0.51.01.1). */
const YEARS_OF_TYPE: Partial<
  Record<
    CampaignType,
    { readonly from: number; readonly to?: number; readonly before: string }
  >
> = {
  [CampaignType.CLAN]: { from: 2807, before: 'The Clans do not exist' },
  [CampaignType.COMSTAR]: {
    from: 2784,
    to: 3081,
    before: 'ComStar does not exist',
  },
};

export const COMMON_CAMPAIGN_STARTS: readonly {
  readonly date: string;
  readonly label: string;
}[] = [2781, 3025, 3050, 3062, 3068, 3131].map((year) => ({
  date: `${year}-01-01`,
  label: `${year} ${getEraForYear(year)}`,
}));

/** The campaign date for a day given as text: midnight UTC. */
export const campaignDateFrom = (day: string): Date =>
  new Date(`${day}T00:00:00.000Z`);

const isDay = (text: string): boolean => {
  const date = campaignDateFrom(text);
  return (
    /^\d{4}-\d\d-\d\d$/.test(text) &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().startsWith(text)
  );
};

/** Why a campaign of this type cannot begin on that day, or null when it can. */
export function campaignStartProblem(
  day: string,
  type: CampaignType,
): string | null {
  if (!isDay(day)) return 'Choose a start date.';
  if (day < EARLIEST_CAMPAIGN_START || day > LATEST_CAMPAIGN_START)
    return `Choose a year from ${FIRST_YEAR} to ${LAST_YEAR}. The star map, factions and units are only known for those years.`;
  const years = YEARS_OF_TYPE[type];
  const year = Number(day.slice(0, 4));
  if (years && year < years.from)
    return `${years.before} before ${years.from}. Choose a later start date or another type.`;
  if (years?.to && year > years.to)
    return `${years.before} after ${years.to}. Choose an earlier start date or another type.`;
  return null;
}
