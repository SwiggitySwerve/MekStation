/**
 * The games this player joined on a friend's computer, for this computer only.
 *
 * `GET`  - the joined games; goes on with the ones a restart interrupted.
 * `POST` - `{address, code, name}` joins through a friend's home door and
 *          begins to keep the record; `{matchId}` asks for the address that
 *          opens a joined game in the browser, once.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { rejectUnexpectedMethod } from '@/api-routes/routeHelpers';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import { applySecurityHeaders } from '@/lib/api/security';
import { getAwayGames } from '@/lib/server/awayGame/defaultAwayGames';

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 200;

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (rejectUnlessSameHost(req, res)) return;
  if (rejectUnexpectedMethod(req, res, ['GET', 'POST'])) return;
  const games = getAwayGames();
  if (!games) {
    res.status(503).json({ error: 'This server keeps no games.' });
    return;
  }
  if (req.method === 'GET') {
    games.resume();
    res.status(200).json({ games: games.list() });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { address, code, name, matchId } = body;
  if (isText(matchId)) {
    const way = await games.wayIn(matchId);
    if (way.ok) res.status(200).json({ url: way.value });
    else res.status(409).json({ error: way.error });
    return;
  }
  if (!isText(address) || !isText(code) || !isText(name)) {
    res.status(400).json({ error: 'Type the address, the code and a name.' });
    return;
  }
  const joined = await games.join({ address, code, name });
  if (joined.ok) res.status(200).json({ game: joined.value });
  else res.status(409).json({ error: joined.error });
}
