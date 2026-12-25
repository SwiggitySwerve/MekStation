/**
 * Playwright-only: GET says whether the named match is in the server's memory.
 * POST first lets go of every match nobody is connected to, not only the named
 * one, without the wait of IDLE_BATTLE_MS; a match somebody is connected to
 * stays.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { isAuthorizedE2ERequest } from '@/api-routes/e2eRequestGuard';
import { rejectUnexpectedMethod } from '@/api-routes/routeHelpers';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<{ inMemory: boolean } | { error: string }>,
): Promise<void> {
  if (!isAuthorizedE2ERequest(req)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  if (rejectUnexpectedMethod(req, res, ['GET', 'POST'])) return;
  const registry = getMatchHostRegistry();
  if (req.method === 'POST') await registry.releaseIdle(1);
  const { matchId } = req.query;
  res.status(200).json({
    inMemory: typeof matchId === 'string' && registry.get(matchId) !== null,
  });
}
