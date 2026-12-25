/**
 * Playwright-only: lets go of a running match nobody is connected to at once,
 * where the server waits IDLE_BATTLE_MS. GET says whether the match is in
 * memory; POST lets go first. One somebody is connected to stays.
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
