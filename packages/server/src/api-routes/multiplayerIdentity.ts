/** One sign-in policy for playing here and asking to play on another computer. */
import type { NextApiRequest, NextApiResponse } from 'next';

import type { IVaultIdentity } from '@/types/vault';

import { rejectMissingPassword } from '@/lib/api/passwordNeeded';
import {
  API_KDF_RATE_LIMIT,
  API_OPEN_SIGN_IN_RATE_LIMIT,
  clientRateLimitKey,
  rateLimit,
  rejectRateLimited,
} from '@/lib/api/security';
import { getIdentityRepository } from '@/services/vault/IdentityRepository';
import { isOpenKey, unlockIdentity } from '@/services/vault/IdentityService';

export function rejectLimitedSignIn(
  req: NextApiRequest,
  res: NextApiResponse,
  password?: string,
): boolean {
  const limit =
    password === undefined
      ? rateLimit(
          clientRateLimitKey(req, 'multiplayer-auth-token-open'),
          API_OPEN_SIGN_IN_RATE_LIMIT,
        )
      : rateLimit(
          clientRateLimitKey(req, 'multiplayer-auth-token'),
          API_KDF_RATE_LIMIT,
        );
  if (!limit.ok) {
    rejectRateLimited(res, limit);
    return true;
  }
  return false;
}

/** Keep the private key in request scope only. Never send it to either browser or host. */
export async function unlockMultiplayerIdentity(
  req: NextApiRequest,
  res: NextApiResponse,
  password?: string,
): Promise<IVaultIdentity | null> {
  const repository = getIdentityRepository();
  const stored = await repository.getActive();
  if (rejectMissingPassword(req, res, stored)) return null;
  if (!stored) {
    res.status(404).json({ error: 'No vault identity configured' });
    return null;
  }
  if (password === undefined && !isOpenKey(stored.encryptedPrivateKey)) {
    res.status(400).json({ error: 'Password is required' });
    return null;
  }

  try {
    return await unlockIdentity(stored, password);
  } catch {
    res.status(401).json({ error: 'Wrong password. Check it and try again.' });
    return null;
  }
}
