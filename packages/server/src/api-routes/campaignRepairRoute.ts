/**
 * /api/campaigns/[id]/repair
 *
 * GET  - what is wrong with the campaign and what its last good save holds, or
 *        null for a sound campaign, one that is not stored here and a Solo one.
 * POST - makes a new campaign from the good save the player was shown and
 *        answers its id; the damaged campaign stays as it is. Its co-op
 *        session ends first, so that nobody goes on in the damaged campaign.
 *        409 while somebody plays in that session, or when the good save is
 *        another one by now.
 *
 * Neither method is open to a friend at the home door.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import type { ICampaignRepairResponse } from '@/types/campaign/CampaignRepair';

import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
  sendCaughtApiError,
} from '@/api-routes/routeHelpers';
import {
  campaignRepairInfo,
  repairCampaign,
} from '@/lib/campaign/authority/campaignRepair';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';

const requestSchema = z.strictObject({
  source: z.enum(['record', 'battle', 'backup']),
  version: z.int().positive(),
});

type ResponseBody =
  | ICampaignRepairResponse
  | { readonly campaignId: string }
  | { readonly error: string };

const RUNNING_SESSION =
  'A co-op session of this campaign is running. End it before repairing the campaign.';

/**
 * Ends the sessions of the campaign that nobody is connected to. The sentence
 * says why one cannot be ended; null when all are.
 */
async function endSessionsOf(campaignId: string): Promise<string | null> {
  const registry = getCampaignHostRegistry();
  const matches = await getDefaultMatchStore().listMatches();
  if (registry.hasOpeningOrLiveSession(campaignId)) return RUNNING_SESSION;
  for (const { matchId, coopCampaign, coopSessionEndedAt } of matches) {
    if (coopCampaign?.campaignId !== campaignId || coopSessionEndedAt) continue;
    const ended = await registry.endIdleSession(matchId, campaignId);
    if (ended === 'live') return RUNNING_SESSION;
    if (ended === 'battle-in-progress')
      return 'A battle of this campaign is still being fought. Finish or end it first.';
  }
  return null;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ResponseBody>,
): Promise<void> {
  if (rejectUnexpectedMethod(req, res, ['GET', 'POST'])) return;
  if (!initializeApiDatabase(res)) return;
  const id = rejectMissingQueryString(
    req,
    res,
    'id',
    'missing or invalid campaign id',
  );
  if (!id) return;
  try {
    if (req.method === 'GET') {
      res.status(200).json({ repair: await campaignRepairInfo(id) });
      return;
    }
    const body = requestSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'missing or invalid request body' });
      return;
    }
    const info = await campaignRepairInfo(id);
    if (!info?.save) {
      res.status(404).json({ error: 'There is nothing to repair from.' });
      return;
    }
    const { source, version } = info.save;
    if (source === body.data.source && version === body.data.version) {
      const open = await endSessionsOf(id);
      if (open) {
        res.status(409).json({ error: open });
        return;
      }
      // Ending idle sessions can wait on the host. Only then take the turn
      // and recheck for a host that was still opening during the first check.
      const registry = getCampaignHostRegistry();
      const result = await registry.inTurnAfterHosts(id, async () =>
        registry.hasOpeningOrLiveSession(id)
          ? null
          : repairCampaign(id, body.data),
      );
      if (!result) {
        res.status(409).json({ error: RUNNING_SESSION });
        return;
      }
      if (result.kind === 'ok') {
        res.status(200).json({ campaignId: result.campaignId });
        return;
      }
    }
    res.status(409).json({
      error:
        'The campaign has changed since. Look at the last good save again.',
    });
  } catch (error) {
    sendCaughtApiError(res, error, 'the campaign could not be repaired');
  }
}
