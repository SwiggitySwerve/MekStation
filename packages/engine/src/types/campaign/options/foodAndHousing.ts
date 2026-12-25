/** Which of the two monthly bills a campaign pays. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

type Read = Partial<ICampaignOptions>;

/** Older saves have one switch for both bills; without it they pay both. */
const together = (options: Read): boolean =>
  options.useFoodAndHousing !== false;

export const paysForFood = (options: Read): boolean =>
  options.payForFood ?? together(options);

export const paysForHousing = (options: Read): boolean =>
  options.payForHousing ?? together(options);

/**
 * Whether housing costs nothing during a journey, as in MekHQ (e7adc2c6f
 * Accountant.java:195). An older save with its one switch pays every month.
 */
export const housingRestsOnJourneys = (options: Read): boolean =>
  options.payForHousing !== undefined;
