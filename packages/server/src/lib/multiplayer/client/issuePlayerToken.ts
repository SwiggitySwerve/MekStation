/**
 * Client-side token issuer.
 *
 * Wave 2 of Phase 4. Takes the user's vault `IVaultIdentity` (which
 * contains the unlocked Ed25519 keypair), derives the network player id,
 * and signs a self-issued bearer token. The token can then be stamped
 * onto every REST request and WebSocket upgrade.
 *
 * Token issuance is local: the client never contacts the server. The
 * server verifies independently via the embedded public key + signature
 * (`verifyPlayerToken`).
 */

import type {
  IPlayerToken,
  IPlayerTokenScope,
} from '@/types/multiplayer/Player';
import type { IVaultIdentity } from '@/types/vault';

import { canonicalTokenPayload } from '@/lib/multiplayer/server/auth';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import {
  signData,
  toBase64,
  fromBase64 as vaultFromBase64,
} from '@/services/vault/IdentityService';

// =============================================================================
// Constants
// =============================================================================

/** Default token lifetime — spec says 1 hour. */
const DEFAULT_TOKEN_TTL_MS = 60 * 60 * 1000;

// =============================================================================
// Issue
// =============================================================================

export interface IIssueTokenOptions {
  /** Token lifetime in ms. Default 1h. */
  ttlMs?: number;
  /** Inject a clock for tests. */
  nowMs?: number;
  /** Socket binding. REST callers omit this (identity token). */
  scope?: IPlayerTokenScope;
}

/** Mint a fresh bearer token for the supplied identity. */
export async function issuePlayerToken(
  identity: IVaultIdentity,
  options: IIssueTokenOptions = {},
): Promise<IPlayerToken> {
  const ttlMs = options.ttlMs ?? DEFAULT_TOKEN_TTL_MS;
  const nowMs = options.nowMs ?? Date.now();

  const publicKeyBytes = vaultFromBase64(identity.publicKey);
  const privateKeyBytes = vaultFromBase64(identity.privateKey);
  const playerId = derivePlayerId(publicKeyBytes);
  const issuedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlMs).toISOString();
  const scope = options.scope;

  const payload = canonicalTokenPayload({
    playerId,
    issuedAt,
    expiresAt,
    scope,
  });
  const payloadBytes = new TextEncoder().encode(payload);
  const signatureBytes = await signData(payloadBytes, privateKeyBytes);

  const token: IPlayerToken = {
    playerId,
    issuedAt,
    expiresAt,
    publicKey: toBase64(publicKeyBytes),
    signature: toBase64(signatureBytes),
    ...(scope ? { scope } : {}),
  };

  return token;
}
