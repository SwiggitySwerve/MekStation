/**
 * What is wrong with a match that stays closed because its record is damaged,
 * for the match's host only. While a battle with hidden information is not
 * over, a host who plays in it gets neither answer: both tell of the other side.
 *
 * `GET`  - `{damage, intact}`: the first damaged entry in words, and how many
 *          entries come before it; null and 0 when no entry can be named.
 * `POST` - save those entries as a replay in this computer's library.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { refuseNewerMatchData } from '@/api-routes/refuseNewerMatchData';
import {
  rejectMissingQueryString,
  rejectUnexpectedMethod,
} from '@/api-routes/routeHelpers';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { recordIsClosedTo } from '@/lib/multiplayer/server/fogMatchMeta';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { publishRecordReplay } from '@/lib/replay-library/publishRecordReplay';
import { logger } from '@/utils/logger';

async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  if (rejectUnexpectedMethod(req, res, ['GET', 'POST'])) return;
  const id = rejectMissingQueryString(
    req,
    res,
    'id',
    'Missing or invalid match id',
  );
  if (!id) return;
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    res.status(401).json({ error: 'Sign in as the host again.' });
    return;
  }
  const store = getDefaultMatchStore();
  const meta = await store.getMatchMeta(id).catch(() => null);
  if (meta?.hostPlayerId !== auth.playerId) {
    res.status(404).json({ error: 'You host no such battle.' });
    return;
  }
  if (recordIsClosedTo(meta, auth.playerId)) {
    res.status(403).json({ error: 'This battle is not over yet.' });
    return;
  }

  try {
    const part = store.intactMatchPart?.(id) ?? null;
    if (req.method === 'POST') {
      if (!part || part.events.length === 0) {
        res.status(409).json({ error: 'No part of this battle can be saved.' });
        return;
      }
      await publishRecordReplay(
        id,
        part.header,
        part.events,
        'Battle With a Damaged Record',
      );
    }
    res.status(200).json({
      damage: part?.message ?? null,
      intact: part?.events.length ?? 0,
    });
  } catch (error) {
    logger.error(`[match-damage] match ${id} could not be read`, error);
    if (req.method === 'POST')
      res.status(500).json({ error: 'The replay could not be saved.' });
    else res.status(200).json({ damage: null, intact: 0 });
  }
}

export default refuseNewerMatchData(handler);
