/**
 * Match History API — `GET /api/multiplayer/history`.
 *
 * The caller's own finished battles, newest first: the matches they hosted or
 * sat in. `?limit=<n>` answers at most `n` and says whether there are more.
 * Carries no unit data, seat tokens or room codes.
 *
 * Authentication: a valid signed `IPlayerToken` in `Authorization: Bearer`,
 * as for `GET /api/multiplayer/lobbies`.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IMatchHistory } from '@/lib/multiplayer/matchHistoryTypes';

import { refuseNewerMatchData } from '@/api-routes/refuseNewerMatchData';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { readMatchHistory } from '@/lib/multiplayer/server/matchHistory';

interface IErrorResponse {
  readonly error: string;
}

/** Answers the signed-in player's match history. */
async function handler(
  req: NextApiRequest,
  res: NextApiResponse<IMatchHistory | IErrorResponse>,
): Promise<void> {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    res.status(405).json({ error: `Method ${req.method} Not Allowed` });
    return;
  }

  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    res.status(401).json({ error: `Unauthorized: ${auth.reason}` });
    return;
  }

  const limit =
    req.query.limit === undefined ? undefined : Number(req.query.limit);
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) {
    res.status(400).json({ error: 'limit must be a whole number above zero' });
    return;
  }

  const store = getDefaultMatchStore();
  try {
    res.status(200).json(await readMatchHistory(store, auth.playerId, limit));
  } catch (e) {
    res.status(500).json({
      error: e instanceof Error ? e.message : 'Failed to list match history',
    });
  }
}

export default refuseNewerMatchData(handler);
