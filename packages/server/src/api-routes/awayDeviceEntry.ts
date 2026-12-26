/** Ask a home host for a seat with this installation's own identity. */
import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import type { IAwayGames } from '@/lib/server/awayGame/awayGames';

import { parseBody } from '@/lib/api/security';
import { TokenIssueBodySchema } from '@/lib/api/securitySchemas';
import { parseDoorAddress } from '@/lib/multiplayer/doorAddress';

import {
  rejectLimitedSignIn,
  unlockMultiplayerIdentity,
} from './multiplayerIdentity';

const DEVICE_ENTRY = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('ask'),
    name: TokenIssueBodySchema.shape.displayName.unwrap(),
    address: z
      .string()
      .max(60)
      .refine((address) => parseDoorAddress(address) !== null),
    password: TokenIssueBodySchema.shape.password,
    returnMatchId: z.string().trim().min(1).max(200).optional(),
  }),
  z.strictObject({
    action: z.literal('check'),
    requestId: z.string().min(1).max(64),
  }),
]);

export async function awayDeviceEntry(
  req: NextApiRequest,
  res: NextApiResponse,
  games: IAwayGames,
): Promise<void> {
  const body = parseBody(
    DEVICE_ENTRY,
    req,
    res,
    'Check the home address and your name.',
  );
  if (!body) return;
  const send = (result: Awaited<ReturnType<IAwayGames['request']>>) => {
    if (result.ok)
      res.status('game' in result.value ? 200 : 202).json(result.value);
    else res.status(409).json({ error: result.error });
  };
  if (body.action === 'check') {
    send(await games.check(body.requestId));
    return;
  }

  const { password, name, address, returnMatchId } = body;
  if (rejectLimitedSignIn(req, res, password)) return;
  const identity = await unlockMultiplayerIdentity(req, res, password);
  if (!identity) return;
  send(await games.request({ name, address, returnMatchId }, identity));
}
