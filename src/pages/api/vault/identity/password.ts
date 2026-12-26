/**
 * The password of this device's identity, for this computer only.
 *
 * `POST {currentPassword?, newPassword?}` sets, changes or, without a new one,
 * takes off the password. An identity that has one needs it here. The key pair
 * stays the same, so the player, their seats and everything they signed do too.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { rejectUnexpectedMethod } from '@/api-routes/routeHelpers';
import {
  ONLY_ITS_OWN_COMPUTER,
  rejectMissingPassword,
} from '@/lib/api/passwordNeeded';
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
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
} from '@/services/vault/identityLimits';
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
    `Use ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters for a new password.`,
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
  // From elsewhere nobody gives an open identity a password of their own, and
  // nobody takes off the one that is needed there.
  const missing = body.newPassword === undefined ? null : stored;
  if (rejectMissingPassword(req, res, missing, ONLY_ITS_OWN_COMPUTER)) return;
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
  const replaced = await repository.replaceStoredKey(
    stored,
    await storePrivateKey(key, body.newPassword),
  );
  if (!replaced)
    return res.status(409).json({
      error:
        'The password was changed in another window meanwhile. That change counts, not this one.',
    });
  res.status(200).json({
    success: true,
    publicIdentity: getPublicIdentity(stored),
    hasPassword: body.newPassword !== undefined,
  });
}
