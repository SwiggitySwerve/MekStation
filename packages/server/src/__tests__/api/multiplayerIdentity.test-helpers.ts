import { generateKeyPairSync, sign } from 'node:crypto';

import type { IPlayerToken } from '@/types/multiplayer/Player';

import { canonicalTokenPayload } from '@/lib/multiplayer/server/auth';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import { encodeTokenForWire } from '@/types/multiplayer/Player';

/** A player with a real Ed25519 identity and a bearer token good for an hour. */
export function identity(displayName?: string) {
  const keys = generateKeyPairSync('ed25519');
  const raw = Buffer.from(
    keys.publicKey.export({ format: 'jwk' }).x!,
    'base64url',
  );
  const playerId = derivePlayerId(raw);
  const payload = {
    playerId,
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  };
  const token: IPlayerToken = {
    ...payload,
    publicKey: raw.toString('base64'),
    signature: sign(
      null,
      Buffer.from(canonicalTokenPayload(payload)),
      keys.privateKey,
    ).toString('base64'),
  };
  return {
    playerId,
    ref: { playerId, displayName: displayName ?? playerId },
    wire: encodeTokenForWire(token),
  };
}
