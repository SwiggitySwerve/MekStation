/**
 * Match History API — `DELETE /api/multiplayer/history/:id`.
 *
 * The host deletes a finished battle and its replay for everyone. Anyone else
 * gets the answer an unknown match gets. 409 for a match that is kept: one
 * still open, a co-op campaign session or a campaign mission.
 * (`DELETE /api/multiplayer/matches/:id` closes a match and deletes nothing.)
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { refuseNewerMatchData } from '@/api-routes/refuseNewerMatchData';
import { rejectMissingQueryString } from '@/api-routes/routeHelpers';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { MatchNotFoundError } from '@/lib/multiplayer/server/IMatchStore';
import { deleteHistoryMatch } from '@/lib/multiplayer/server/matchHistory';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';

type Reply = { readonly ok: true } | { readonly error: string };

/** Deletes one finished battle for its host. */
async function handler(
  req: NextApiRequest,
  res: NextApiResponse<Reply>,
): Promise<void> {
  const id = rejectMissingQueryString(
    req,
    res,
    'id',
    'Missing or invalid match id',
  );
  if (!id) return;
  if (req.method !== 'DELETE') {
    res.setHeader('Allow', ['DELETE']);
    res.status(405).json({ error: `Method ${req.method} Not Allowed` });
    return;
  }

  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    res.status(401).json({ error: `Unauthorized: ${auth.reason}` });
    return;
  }

  const store = getDefaultMatchStore();
  try {
    const deletion = await deleteHistoryMatch(
      store,
      id,
      auth.playerId,
      getMatchHostRegistry().closeMatch,
    );
    if (deletion.kind === 'not-found') {
      res.status(404).json({ error: new MatchNotFoundError(id).message });
    } else if (deletion.kind === 'refused') {
      res.status(409).json({ error: deletion.reason });
    } else if (deletion.kind === 'unsupported') {
      res
        .status(501)
        .json({ error: 'This server keeps matches in memory only.' });
    } else {
      res.status(200).json({ ok: true });
    }
  } catch (e) {
    res.status(500).json({
      error: e instanceof Error ? e.message : 'Failed to delete match',
    });
  }
}

export default refuseNewerMatchData(handler);
