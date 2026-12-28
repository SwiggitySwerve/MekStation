/**
 * /api/campaigns collection endpoint
 *
 * GET — returns `ICampaignSummary[]` for every stored campaign, newest
 * saved first. Lightweight projection — never the full body.
 * Unreadable rows are omitted from the array and listed in
 * `X-MekStation-Campaign-List-Omissions` (id and reason only).
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { ICampaignSummary } from '@/types/campaign/SerializedCampaign';

import { initializeRouteDatabase } from '@/api-routes/routeHelpers.database';
import { sendCaughtApiError } from '@/api-routes/routeHelpers.http';
import {
  CAMPAIGN_LIST_OMISSIONS_HEADER,
  encodeCampaignListOmissions,
} from '@/lib/campaign/persistence/campaignListOmissions';
import { readCampaignRows } from '@/services/campaignPersistence/campaignRows';

type ErrorResponse = { error: string };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<readonly ICampaignSummary[] | ErrorResponse>,
): Promise<void> {
  // This endpoint reads saved summaries and does not resolve force stats.
  if (!initializeRouteDatabase(res)) return;

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  try {
    const rows = readCampaignRows();
    const { summaries, omitted } =
      rows.length === 0
        ? { summaries: [], omitted: [] }
        : (
            await import('@/services/campaignPersistence/CampaignReads')
          ).summarizeCampaignRows(rows);
    // Always set the header (including `[]`) so clients can tell a
    // current server from one that never advertised omissions.
    res.setHeader(
      CAMPAIGN_LIST_OMISSIONS_HEADER,
      encodeCampaignListOmissions(omitted),
    );
    res.setHeader(
      'Access-Control-Expose-Headers',
      CAMPAIGN_LIST_OMISSIONS_HEADER,
    );
    res.status(200).json(summaries);
  } catch (error) {
    sendCaughtApiError(res, error, 'failed to list campaigns');
  }
}
