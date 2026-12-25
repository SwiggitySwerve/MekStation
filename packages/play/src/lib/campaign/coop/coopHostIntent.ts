import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICampaignApplyGmInterventionIntent,
  ICampaignEvent,
  ICampaignIntent,
} from '@/types/campaign/CampaignSync';

import {
  campaignEventFromMessage,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

/** The answer when the campaign's co-op match has no active host transport. */
export const NO_LIVE_HOST = 'no live host connection';

/**
 * Send `intent` to `campaign`'s live co-op host and resolve with the host's
 * answer: null once an event `settles` accepts arrives, the reason (or code)
 * of the Error frame carrying the intent's id, the message of a transport
 * error or a send that threw, or NO_LIVE_HOST when no host-role transport is
 * active. There is no timeout: an unanswered command stays pending, as the
 * co-op day advance does.
 */
export function sendCoopHostIntent(
  campaign: ICampaign,
  intent: ICampaignIntent | ICampaignApplyGmInterventionIntent,
  settles: (event: ICampaignEvent) => boolean,
): Promise<string | null> {
  const transport = getActiveCampaignSyncTransport(
    getCoopMatchId(campaign.coopSession),
  );
  if (transport?.role !== 'host') return Promise.resolve(NO_LIVE_HOST);
  return new Promise((resolve) => {
    const stops: (() => void)[] = [];
    const answer = (refusal: string | null): void => {
      stops.forEach((stop) => stop());
      resolve(refusal);
    };
    stops.push(
      transport.onFrame((message) => {
        if (message.kind === 'Error' && message.intentId === intent.intentId) {
          answer(message.reason ?? message.code);
          return;
        }
        const event =
          message.kind === 'CampaignEvent'
            ? campaignEventFromMessage(message)
            : null;
        if (event?.campaignId === campaign.id && settles(event)) answer(null);
      }),
      transport.onError((error) =>
        answer(error instanceof Error ? error.message : 'campaign sync error'),
      ),
    );
    try {
      transport.sendHostIntent(intent);
    } catch (error) {
      answer(error instanceof Error ? error.message : 'co-op push failed');
    }
  });
}
