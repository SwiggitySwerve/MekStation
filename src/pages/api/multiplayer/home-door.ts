/**
 * The host's control of the home door, for this computer only.
 *
 * `GET`    - the home network addresses of this computer and the door's state.
 * `POST`   - open the door for one battle or co-op campaign, before or during
 *            the battle: `{address, matchId}` with the host's bearer token, or in
 *            a battle the first host's. A finished battle takes only Forget.
 * `DELETE` - close it and drop everyone who came through it.
 *
 * The door itself refuses this route: it is not on its allow list.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import type { IHomeDoor } from '@/lib/server/homeDoorRegistry';

import { rejectUnexpectedMethod } from '@/api-routes/routeHelpers';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import { applySecurityHeaders } from '@/lib/api/security';
import { mayOpenHomeDoor } from '@/lib/multiplayer/homeDoorGame';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { isMatchNotFound } from '@/lib/multiplayer/server/IMatchStore';
import { awayGuests } from '@/lib/server/homeDoorDevices';
import {
  getHomeDoor,
  TURNED_OFF_MEANWHILE,
  watchTurnedOff,
} from '@/lib/server/homeDoorRegistry';

const CO_OP_MISSION_REFUSAL =
  'Let a friend join from the campaign page; its battles are included.';

const id = z.string().min(1).max(200);
const decision = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('allow'),
    requestId: id,
    playerId: id.optional(),
  }),
  z.strictObject({ action: z.literal('decline'), requestId: id }),
  z.strictObject({ action: z.literal('forget'), deviceId: id }),
]);

async function state(door: IHomeDoor) {
  const status = door.status();
  const addresses = door.addresses();
  if (!status.open || !status.requests?.length) return { addresses, status };
  return {
    addresses,
    status: { ...status, awayPlayers: await awayGuests(status.matchId) },
  };
}

/** Open the door for the game whose host, or first host, is asking. */
async function open(
  door: IHomeDoor,
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  const turnedOff = watchTurnedOff(req);
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    res.status(401).json({ error: 'Sign in as the host again.' });
    return;
  }
  const { matchId, ...input } = (req.body ?? {}) as Record<string, unknown>;
  const { address, resume } = input;
  const device = 'action' in input ? decision.safeParse(input) : null;
  if (device && !device.success) {
    res.status(400).json({ error: 'Name the device or request.' });
    return;
  }
  const network =
    resume === true && address === undefined
      ? { resume: true as const }
      : resume === undefined && typeof address === 'string'
        ? { address }
        : null;
  if ((!network && !device) || typeof matchId !== 'string' || !matchId) {
    res.status(400).json({ error: 'Name the network and the battle.' });
    return;
  }
  const meta = await getDefaultMatchStore()
    .getMatchMeta(matchId)
    .catch((error: unknown) => {
      if (isMatchNotFound(error)) return null;
      throw error;
    });
  // Guests join a campaign by its code, which it has until the host ends it.
  if (
    !meta ||
    (meta.status === 'completed' && input.action !== 'forget') ||
    (meta.coopCampaign && !meta.roomCode)
  ) {
    res.status(404).json({ error: 'This game is over.' });
    return;
  }
  if (!mayOpenHomeDoor(meta, auth.playerId)) {
    res.status(403).json({ error: 'Only the host can let others join.' });
    return;
  }
  if (meta.coopMission) {
    res.status(409).json({ error: CO_OP_MISSION_REFUSAL });
    return;
  }
  if (device?.success) {
    const outcome = await door.decide(matchId, device.data);
    if (!outcome.ok) {
      res.status(409).json({ error: outcome.error });
      return;
    }
    res.status(200).json(await state(door));
    return;
  }
  if (!network) {
    res.status(400).json({ error: 'Name the network and the battle.' });
    return;
  }
  if (resume && (meta.status !== 'active' || meta.coopCampaign)) {
    res.status(409).json({ error: 'Only a running battle can be resumed.' });
    return;
  }
  const opened = turnedOff()
    ? TURNED_OFF_MEANWHILE
    : await door.open({
        ...network,
        matchId: meta.matchId,
        // A running battle has no code any more; its page goes by the match id.
        roomCode: meta.roomCode ?? meta.matchId,
        campaignId: meta.coopCampaign?.campaignId,
      });
  if (!opened.ok) {
    res.status(409).json({ error: opened.error });
    return;
  }
  res.status(200).json(await state(door));
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (rejectUnlessSameHost(req, res)) return;
  if (rejectUnexpectedMethod(req, res, ['GET', 'POST', 'DELETE'])) return;
  const door = getHomeDoor();
  if (!door) {
    res.status(503).json({ error: 'This server cannot let others join.' });
    return;
  }
  if (req.method === 'POST') return open(door, req, res);
  if (req.method === 'DELETE') await door.close();
  res.status(200).json(await state(door));
}
