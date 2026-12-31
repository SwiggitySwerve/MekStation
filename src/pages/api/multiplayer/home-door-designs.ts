/**
 * Sharing a saved design with a link through the home door, for this computer
 * only. `GET /api/multiplayer/home-door` lists what is shared.
 *
 * `POST`   - `{unitId, address, accept}`: make the design's file and give it a
 *            link; a closed door opens at `address`. When the file leaves
 *            something out and `accept` is not true, nothing is shared and
 *            `caveats` says what.
 * `DELETE` - `{unitId}`: end the link.
 *
 * The door itself refuses this route: it is not on its allow list.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import {
  initializeApiDatabase,
  rejectUnexpectedMethod,
} from '@/api-routes/routeHelpers';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import { applySecurityHeaders } from '@/lib/api/security';
import { designFileOf } from '@/lib/server/designFile';
import {
  getHomeDoor,
  TURNED_OFF_MEANWHILE,
  watchTurnedOff,
} from '@/lib/server/homeDoorRegistry';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (rejectUnlessSameHost(req, res)) return;
  if (rejectUnexpectedMethod(req, res, ['POST', 'DELETE'])) return;
  const door = getHomeDoor();
  if (!door) {
    res.status(503).json({ error: 'This server cannot share designs.' });
    return;
  }
  const { unitId, address, accept } = (req.body ?? {}) as Record<
    string,
    unknown
  >;
  if (typeof unitId !== 'string' || !unitId) {
    res.status(400).json({ error: 'Name the design.' });
    return;
  }
  const state = () => ({ addresses: door.addresses(), status: door.status() });
  if (req.method === 'DELETE') {
    await door.unshare(unitId);
    res.status(200).json(state());
    return;
  }
  if (!initializeApiDatabase(res)) return;
  const turnedOff = watchTurnedOff(req);
  const file = await designFileOf(unitId);
  if ('error' in file) {
    res.status(409).json({ error: file.error });
    return;
  }
  const { caveats, ...design } = file;
  if (caveats.length > 0 && accept !== true) {
    res.status(200).json({ ...state(), caveats });
    return;
  }
  const shared = turnedOff()
    ? TURNED_OFF_MEANWHILE
    : await door.share(
        { unitId, ...design },
        typeof address === 'string' ? address : '',
      );
  if (!shared.ok) {
    res.status(409).json({ error: shared.error });
    return;
  }
  res.status(200).json(state());
}
