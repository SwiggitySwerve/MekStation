/**
 * Co-op session start on a campaign that holds a contract above the reader
 * level: refused with a named reason.
 *
 * The campaign sync path carries no version gate, and a host and guest would
 * each fold the contract with the legacy rules. The check reads the STORED
 * campaign (the co-op `state` is a roster projection and has no contracts) and
 * runs before any match, seat, force claim or host registration exists.
 */
import type { NextApiResponse } from 'next';

import { initializeApiDatabase } from '@/api-routes/routeHelpers';
import { checkCampaign } from '@/lib/campaign/authority/campaignRepair';
import { bodyHoldsInertContract } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';

const COOP_LIFECYCLE_BLOCKED_CODE = 'CAMPAIGN_COOP_LIFECYCLE_BLOCKED';
const COOP_LIFECYCLE_BLOCKED_REASON = 'contract-rules-not-supported-in-coop';

/**
 * True when the start was refused and the response is already sent.
 * The match route may be the first request a server sees, so the database is
 * opened here the way the campaign routes open it; if it cannot be opened the
 * start fails closed with that route helper's 500.
 */
export function refuseCoopStartOnLifecycleCampaign(
  res: NextApiResponse,
  campaignId: string,
): boolean {
  if (!initializeApiDatabase(res)) return true;
  const stored = readCampaign(campaignId);
  if (stored.kind !== 'ok') return false;
  if (!bodyHoldsInertContract(stored.record.body)) return false;
  res.status(409).json({
    error:
      'This campaign has contracts that use newer rules, and co-op sessions do not support them yet. You can keep playing it solo, or wait for a version that supports both. Nothing was changed.',
    code: COOP_LIFECYCLE_BLOCKED_CODE,
    reason: COOP_LIFECYCLE_BLOCKED_REASON,
  });
  return true;
}

/**
 * Co-op session start on a campaign that takes no saves (`campaignRepair.ts`):
 * its friends would play on in a campaign that keeps nothing. True when the
 * start was refused and the response is already sent.
 */
export async function refuseCoopStartOnDamagedCampaign(
  res: NextApiResponse,
  campaignId: string,
): Promise<boolean> {
  const { damage } = await checkCampaign(campaignId);
  if (!damage) return false;
  res.status(409).json({
    error: `${damage.detail} It cannot be hosted.`,
    code: 'CAMPAIGN_DAMAGED',
    reason: damage.reason,
  });
  return true;
}
