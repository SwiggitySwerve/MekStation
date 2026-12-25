import { getEventStore } from '@/lib/events/EventStoreService';
import { type IBaseEvent } from '@/types/events';
import { createCampaignEvent } from '@/utils/events/eventFactory';

export const CampaignOutcomeEventTypes = {
  PendingOutcomeAdded: 'PendingOutcomeAdded',
} as const;

export interface IPendingOutcomeAddedPayload {
  readonly campaignId: string;
  readonly matchId: string;
  readonly contractId: string | null;
  readonly scenarioId: string | null;
  readonly queueLength: number;
}

export function emitPendingOutcomeAdded(
  params: IPendingOutcomeAddedPayload,
): IBaseEvent<IPendingOutcomeAddedPayload> {
  const event = createCampaignEvent(
    CampaignOutcomeEventTypes.PendingOutcomeAdded,
    params,
    params.campaignId,
    params.contractId ?? undefined,
    {
      gameId: params.matchId,
    },
  );

  getEventStore().append(event);
  return event;
}
