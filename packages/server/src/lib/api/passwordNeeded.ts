import type { NextApiRequest, NextApiResponse } from 'next';

import type { IStoredIdentity } from '@/types/vault';

import { isOpenKey } from '@/services/vault/IdentityService';
import { PASSWORD_NEEDED } from '@/services/vault/passwordNeeded';

import { isLoopbackConnection } from './security';

export { ONLY_ITS_OWN_COMPUTER } from '@/services/vault/passwordNeeded';

/**
 * The one rule for playing without a password: only over a connection from
 * this computer. Everybody else is refused here unless the identity has a
 * password, which the route then checks. Returns true when it refused.
 */
export function rejectMissingPassword(
  req: NextApiRequest,
  res: NextApiResponse,
  identity: IStoredIdentity | null,
  error: string = PASSWORD_NEEDED,
): boolean {
  if (isLoopbackConnection(req)) return false;
  if (identity && !isOpenKey(identity.encryptedPrivateKey)) return false;
  res.status(403).json({ error, code: 'OPERATOR_PASSWORD_NEEDED' });
  return true;
}
