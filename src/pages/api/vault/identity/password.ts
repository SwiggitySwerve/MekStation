/**
 * The password of this device's identity, for this computer only.
 *
 * `POST {currentPassword?, newPassword?}` sets, changes or, without a new one,
 * takes off the password. An identity that has one needs it here. The key pair
 * stays the same, so the player, their seats and everything they signed do too.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { rejectUnexpectedMethod } from '@/api-routes/routeHelpers';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import {
  API_KDF_RATE_LIMIT,
  applySecurityHeaders,
  clientRateLimitKey,
  parseBody,
  rateLimit,
  rejectRateLimited,
} from '@/lib/api/security';
import { IdentityPasswordBodySchema } from '@/lib/api/securitySchemas';
import { getIdentityRepository } from '@/services/vault/IdentityRepository';
import {
  getPublicIdentity,
  openPrivateKey,
  storePrivateKey,
} from '@/services/vault/IdentityService';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  applySecurityHeaders(res);
  if (rejectUnlessSameHost(req, res)) return;
  if (rejectUnexpectedMethod(req, res, ['POST'])) return;
  const body = parseBody(
    IdentityPasswordBodySchema,
    req,
    res,
    'Password must be at least 8 characters',
    { includeDetails: false },
  );
  if (!body) return;
  const limit = rateLimit(
    clientRateLimitKey(req, 'vault-identity-password'),
    API_KDF_RATE_LIMIT,
  );
  if (!limit.ok) return rejectRateLimited(res, limit);

  const repository = getIdentityRepository();
  const stored = await repository.getActive();
  if (!stored) return res.status(404).json({ error: 'No identity found' });

  let key: Uint8Array<ArrayBuffer>;
  try {
    key = new Uint8Array(
      await openPrivateKey(stored.encryptedPrivateKey, body.currentPassword),
    );
  } catch {
    return res
      .status(401)
      .json({ error: 'Wrong password. Check it and try again.' });
  }
  await repository.replaceStoredKey(
    stored.id,
    await storePrivateKey(key, body.newPassword),
  );
  res.status(200).json({
    success: true,
    publicIdentity: getPublicIdentity(stored),
    hasPassword: body.newPassword !== undefined,
  });
}
