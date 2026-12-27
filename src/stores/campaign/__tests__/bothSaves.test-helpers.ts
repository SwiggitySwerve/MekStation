import {
  deserializeCampaignBody,
  serializeCampaign as serializeBody,
} from '@/lib/campaign/persistence/serializeCampaign';

import {
  deserializeCampaign,
  serializeCampaign,
} from '../useCampaignStore.persistence';

/** The campaign as each of the two saved copies reads back. */
export function bothSaves(campaign: Parameters<typeof serializeBody>[0]) {
  const local = deserializeCampaign(
    JSON.parse(JSON.stringify(serializeCampaign(campaign, [], [], {}))),
  );
  const server = deserializeCampaignBody(
    JSON.parse(JSON.stringify(serializeBody(campaign))),
  );
  return [local, server] as const;
}
