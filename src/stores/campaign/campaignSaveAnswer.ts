/** What an ordinary campaign PUT answer actually proves. */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import { withReadableLogs } from '@/lib/campaign/persistence/waitingLogs';
import { withoutUnreadRecords } from '@/lib/campaign/salvage/unreadSalvageRecords';

import {
  campaignChangesSupported,
  offersCampaignChanges,
} from './campaignChanges';
import { isSameCampaignContent } from './campaignFlushedCopy';
import {
  campaignWriteEvidence,
  matchesCampaignWriteSource,
} from './campaignWriteReceipt';

export interface ISentCampaignSave {
  readonly envelope: SerializedCampaign;
  readonly instanceId: string | null;
  readonly devicePlaceholder: boolean;
  readonly trade: boolean;
  readonly includesPilotRecords: boolean;
}

/** House rules and previously unreadable logs are retained by the server. */
export function sameChange(
  sent: SerializedCampaign,
  stored: SerializedCampaign,
): boolean {
  const pendingBattleOutcomes = withReadableLogs(
    sent.body.pendingBattleOutcomes,
    stored.body.pendingBattleOutcomes,
  );
  return isSameCampaignContent(
    withoutUnreadRecords({ ...sent.body, pendingBattleOutcomes }),
    withoutUnreadRecords(stored.body),
  );
}

export function campaignSaveAnswer(
  sent: ISentCampaignSave,
  response: Response,
  writeId: string | undefined,
  record: SerializedCampaign,
): 'saved' | 'superseded' | 'conflict' | 'invalid' {
  const { envelope, instanceId, trade, includesPilotRecords } = sent;
  const proof = campaignWriteEvidence(response, writeId, envelope.version);
  const verified = proof === 'verified';
  // The old save protocol could change a device placeholder on first contact.
  // A trade, a receipt and every advertised source require the known instance.
  const strict =
    trade ||
    includesPilotRecords ||
    verified ||
    offersCampaignChanges(response) ||
    campaignChangesSupported(envelope.campaignId, instanceId);
  // A different legacy host may refuse the write, but cannot confirm it.
  const bindInstance = strict || (response.ok && !sent.devicePlaceholder);
  if (
    proof === 'invalid' ||
    !matchesCampaignWriteSource(record, {
      campaignId: envelope.campaignId,
      rootForceId: envelope.body.rootForceId,
      instanceId: bindInstance ? instanceId : null,
    })
  )
    return 'invalid';
  // A page-close replacement did not send this request's side effects.
  if (includesPilotRecords && !writeId) return 'invalid';

  if (response.status === 409) {
    if (!canLoadCampaignRecord(record, envelope.campaignId)) return 'invalid';
    if (verified && record.version > envelope.version) return 'superseded';
    // A second writer may have saved this same change. A roster snapshot on
    // its own cannot attest to a separate pilot award in the same transaction.
    return !includesPilotRecords &&
      record.version >= envelope.version &&
      (instanceId === null || record.instanceId === instanceId) &&
      sameChange(envelope, record)
      ? 'saved'
      : 'conflict';
  }
  if (
    record.version < envelope.version ||
    (strict && record.version !== envelope.version)
  )
    return 'invalid';
  // Even a 200 from an older server is not evidence for an unrelated trade.
  // A confirmed id binds the entire submitted body, including pilot effects.
  if (
    (trade || (strict && !verified && writeId)) &&
    !sameChange(envelope, record)
  )
    return 'invalid';
  return 'saved';
}
