/** A freshly signed player token for the token suites. Not a test file. */

import type {
  IPlayerToken,
  IPlayerTokenScope,
} from '@/types/multiplayer/Player';

import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import { generateKeyPair, signData } from '@/services/vault/IdentityService';

import { canonicalTokenPayload } from '../auth';

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

export async function mintToken(opts?: {
  ttlMs?: number;
  issuedOffsetMs?: number;
  scope?: IPlayerTokenScope;
}): Promise<{
  token: IPlayerToken;
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}> {
  const kp = await generateKeyPair();
  const playerId = derivePlayerId(kp.publicKey);
  const now = Date.now();
  const issuedAt = new Date(now + (opts?.issuedOffsetMs ?? 0)).toISOString();
  const expiresAt = new Date(now + (opts?.ttlMs ?? 60_000)).toISOString();
  const payload = canonicalTokenPayload({
    playerId,
    issuedAt,
    expiresAt,
    scope: opts?.scope,
  });
  const signature = await signData(
    new TextEncoder().encode(payload),
    kp.privateKey,
  );
  const token: IPlayerToken = {
    playerId,
    issuedAt,
    expiresAt,
    publicKey: toBase64(kp.publicKey),
    signature: toBase64(signature),
    ...(opts?.scope ? { scope: opts.scope } : {}),
  };
  return { token, publicKey: kp.publicKey, privateKey: kp.privateKey };
}
