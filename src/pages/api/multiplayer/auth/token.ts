/**
 * Multiplayer Token Issuance API.
 *
 * `POST /api/multiplayer/auth/token` — mint a signed `IPlayerToken` for
 * the active vault identity. The client never holds the private key
 * directly; the server unlocks the identity (using the supplied
 * password, if the identity has one) and signs the token in-process. An
 * identity without a password signs in whoever connects from this computer
 * and nobody else (`passwordNeeded.ts`).
 * The wire-encoded token is
 * returned and the caller can stamp it onto the WebSocket query string
 * via the multiplayer client.
 *
 * Wave 5 of Phase 4 (capstone integration). This endpoint exists so the
 * lobby UI doesn't have to ask the user to expose their vault private
 * key to the browser. A future hardened auth path would mint short-lived
 * tokens against an OAuth provider; for the capstone scope, password +
 * server-side signing is sufficient.
 *
 * Body: `{password?, displayName?, ttlMs?}`.
 * Response: `{token: <base64-json>, playerId, displayName, publicKey}`
 *           or `{error}`.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { consumeE2ETokenTtlOverride } from '@/api-routes/e2eTokenTtlRoute';
import {
  rejectLimitedSignIn,
  unlockMultiplayerIdentity,
} from '@/api-routes/multiplayerIdentity';
import { rejectUnexpectedMethod } from '@/api-routes/routeHelpers';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import { applySecurityHeaders, parseBody } from '@/lib/api/security';
import { TokenIssueBodySchema } from '@/lib/api/securitySchemas';
import { issuePlayerToken } from '@/lib/multiplayer/client/issuePlayerToken';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { DISPLAY_NAME_MAX_LENGTH } from '@/services/vault/identityLimits';
import { encodeTokenForWire } from '@/types/multiplayer/Player';

// =============================================================================
// Constants
// =============================================================================

const DEFAULT_TTL_MS = 60 * 60 * 1000; // 1 hour
const MAX_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours hard cap

// =============================================================================
// Types
// =============================================================================

interface IIssueResponse {
  token: string;
  playerId: string;
  displayName: string;
  publicKey: string;
  expiresAt: string;
}

interface IErrorResponse {
  error: string;
}

// =============================================================================
// Handler
// =============================================================================

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<IIssueResponse | IErrorResponse>,
): Promise<void> {
  applySecurityHeaders(res);
  if (rejectUnlessSameHost(req, res)) return;
  if (rejectUnexpectedMethod(req, res, ['POST'])) return;

  const body = parseBody(
    TokenIssueBodySchema,
    req,
    res,
    'Password is required',
  );
  if (!body) return;
  const { password, displayName, ttlMs } = body;

  if (rejectLimitedSignIn(req, res, password)) return;
  // The E2E-only route may supply a short default for exactly one normal
  // vault mint. An explicit caller value always wins and production keeps
  // the one-hour default because no guarded route can arm an override.
  const ttl = Math.min(
    ttlMs ?? consumeE2ETokenTtlOverride() ?? DEFAULT_TTL_MS,
    MAX_TTL_MS,
  );

  const identity = await unlockMultiplayerIdentity(req, res, password);
  if (!identity) return;

  try {
    const token = await issuePlayerToken(identity, { ttlMs: ttl });
    const { playerId, expiresAt } = token;

    // Vault names can be longer than play allows. Keep the full name in the vault.
    const finalDisplayName =
      displayName ??
      identity.displayName
        .slice(0, DISPLAY_NAME_MAX_LENGTH)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trimEnd();
    // Other players see this name on the seat and in the co-op player list.
    const players = getDefaultPlayerStore();
    await players.getOrCreatePlayer({
      playerId,
      publicKey: identity.publicKey,
      displayName: finalDisplayName,
    });
    await players.updateProfile(playerId, { displayName: finalDisplayName });

    res.status(200).json({
      token: encodeTokenForWire(token),
      playerId,
      displayName: finalDisplayName,
      publicKey: identity.publicKey,
      expiresAt,
    });
  } catch (e) {
    res.status(500).json({
      error: e instanceof Error ? e.message : 'Failed to mint token',
    });
  }
}
