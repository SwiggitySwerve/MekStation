/**
 * GET /api/multiplayer/closed-records
 *
 * The ids of the matches on this computer whose record is closed: they hide
 * something and are not over. The desktop app leaves them out of an export.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { refuseNewerMatchData } from '@/api-routes/refuseNewerMatchData';
import {
  rejectUnexpectedMethod,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { recordIsClosed } from '@/lib/multiplayer/server/fogMatchAdmission';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';

async function handler(
  req: NextApiRequest,
  res: NextApiResponse<{ matchIds: readonly string[] } | ApiErrorResponse>,
): Promise<void> {
  if (rejectUnexpectedMethod(req, res, ['GET'])) return;
  const matches = await getDefaultMatchStore().listMatches();
  res.status(200).json({
    matchIds: matches.filter(recordIsClosed).map(({ matchId }) => matchId),
  });
}

export default refuseNewerMatchData(handler);
