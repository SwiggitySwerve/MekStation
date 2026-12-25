/**
 * `POST /api/multiplayer/matches/:id/settle`: the host of a co-op mission lets
 * the server fight its launched battle to the end without anyone playing it.
 * Answers 202 once the battle is under way, also when it already was; the
 * session's battle list says how far it is.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { refuseNewerMatchData } from '@/api-routes/refuseNewerMatchData';
import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
} from '@/api-routes/routeHelpers';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import {
  settleCoopBattle,
  SettlementRefusal,
} from '@/lib/multiplayer/server/settleCoopBattle';
import { logger } from '@/utils/logger';

async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  if (rejectUnlessSameHost(req, res)) return;
  if (rejectUnexpectedMethod(req, res, ['POST'])) return;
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
  if (!initializeApiDatabase(res)) return;
  const store = getDefaultMatchStore();
  const meta = await store.getMatchMeta(id).catch(() => null);
  if (!meta?.coopMission || meta.hostPlayerId !== auth.playerId) {
    res.status(404).json({ error: 'You host no such battle.' });
    return;
  }
  try {
    await settleCoopBattle(getMatchHostRegistry(), store, meta);
    res.status(202).json({ ok: true });
  } catch (error) {
    if (error instanceof SettlementRefusal) {
      res.status(409).json({ error: error.message });
      return;
    }
    logger.error(`[match-settle] match ${id} could not be settled`, error);
    res.status(500).json({ error: 'The server could not settle this battle.' });
  }
}

export default refuseNewerMatchData(handler);
