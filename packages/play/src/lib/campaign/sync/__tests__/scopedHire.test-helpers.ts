import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

/** One scoped hire - the fact whose EFFECT must follow its scope. */
export function scopedHire(
  campaignId: string,
  sequence: number,
  scope: ICampaignEvent['scope'],
  pilotId: string,
): ICampaignEvent {
  return {
    type: 'PilotHired',
    sequence,
    campaignId,
    ts: '2026-01-01T00:00:01.000Z',
    authorPlayerId: 'gm-player',
    scope,
    payload: { pilot: { pilotId, name: 'Ghost' }, cost: 1 },
  };
}
