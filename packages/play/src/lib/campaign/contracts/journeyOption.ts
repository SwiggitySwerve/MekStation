import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

/** Whether journeys cost their real price for this campaign's new offers. */
export const hasRealJourneys = ({
  payForTransport,
  realJourneyCosts,
}: Partial<ICampaignOptions>): boolean =>
  realJourneyCosts === true && payForTransport !== false;
