import handler from '@/pages/api/multiplayer/matches';

import { mockReqRes } from './nextApiMocks';

/**
 * Sends a create request from this computer to the route and answers what it
 * recorded. The socket address is what the rate limit is keyed on.
 */
export async function postCreateFromLoopback(body: object) {
  const { req, res, result } = mockReqRes({
    method: 'POST',
    headers: { host: 'test.local' },
    body,
  });
  await handler(
    Object.assign(req, { socket: { remoteAddress: '127.0.0.1' } }),
    res,
  );
  return result;
}
