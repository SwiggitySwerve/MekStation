import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

/**
 * Whether a request carries a campaign envelope. Checks the fields the
 * campaign routes themselves depend on; the deep shape is the client
 * builder's contract (`buildSerializedCampaign`).
 */
export function isCampaignEnvelope(
  value: unknown,
): value is SerializedCampaign {
  if (typeof value !== 'object' || value === null) return false;
  const envelope = value as Partial<SerializedCampaign>;
  return (
    typeof envelope.campaignId === 'string' &&
    typeof envelope.schemaVersion === 'number' &&
    typeof envelope.body === 'object' &&
    envelope.body !== null
  );
}
