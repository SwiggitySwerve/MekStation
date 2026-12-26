/* eslint-disable typescript-eslint/no-require-imports */
/**
 * The credential a multiplayer socket upgrade carries: where it is read from
 * and how it is verified. multiplayerHttpServer.js is the only caller.
 */

const { createPublicKey, verify: verifySignature } = require('node:crypto');

const traceMultiplayerSocket = process.env.MULTIPLAYER_SOCKET_TRACE === '1';

function traceSocket(message) {
  if (!traceMultiplayerSocket) return;
  // eslint-disable-next-line no-console
  console.log(`[mp-socket:trace] ${message}`);
}

// =============================================================================
// Inlined Wave 2 token verification (mirror of packages/server/src/lib/multiplayer/server/auth.ts)
//
// This file is plain CommonJS so it can't import the TS verification path
// directly. The logic below is intentionally a small mirror of `auth.ts`
// — both must produce byte-identical canonical signing payloads or
// every upgrade will fail. If you change the canonical payload or the
// playerId derivation here, also change the TS side (and vice versa).
// =============================================================================

const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const PLAYER_ID_PREFIX = 'pid_';
const PLAYER_ID_BYTES = 20;
const CLOCK_DRIFT_MS = 10_000;
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function bytesToBase58(bytes) {
  if (bytes.length === 0) return '';
  let leadingZeros = 0;
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
    leadingZeros += 1;
  }
  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte);
  }
  const out = [];
  while (value > 0n) {
    out.push(BASE58_ALPHABET[Number(value % 58n)]);
    value /= 58n;
  }
  for (let i = 0; i < leadingZeros; i += 1) out.push(BASE58_ALPHABET[0]);
  return out.reverse().join('');
}

function deriveServerPlayerId(publicKeyBytes) {
  if (publicKeyBytes.length < PLAYER_ID_BYTES) return null;
  return (
    PLAYER_ID_PREFIX + bytesToBase58(publicKeyBytes.slice(0, PLAYER_ID_BYTES))
  );
}

function canonicalPayload(playerId, issuedAt, expiresAt, scope, homeSession) {
  // Shared with auth.ts. Omitted fields preserve the original signed bytes.
  if (
    scope &&
    typeof scope === 'object' &&
    (scope.kind === 'match' || scope.kind === 'campaign-session') &&
    typeof scope.id === 'string' &&
    scope.id.length > 0
  ) {
    return JSON.stringify({
      expiresAt,
      homeSession,
      issuedAt,
      playerId,
      scope: { id: scope.id, kind: scope.kind },
    });
  }
  return JSON.stringify({ expiresAt, issuedAt, playerId });
}

function createEd25519PublicKey(publicKeyBytes) {
  return createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyBytes)]),
    format: 'der',
    type: 'spki',
  });
}

function decodeWireToken(wire) {
  if (typeof wire !== 'string' || wire.length === 0) return null;
  let json;
  try {
    json = Buffer.from(wire, 'base64').toString('utf8');
  } catch {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const { playerId, issuedAt, expiresAt, publicKey, signature, scope } = parsed;
  if (
    typeof playerId !== 'string' ||
    typeof issuedAt !== 'string' ||
    typeof expiresAt !== 'string' ||
    typeof publicKey !== 'string' ||
    typeof signature !== 'string'
  ) {
    return null;
  }
  if (scope !== undefined) {
    if (
      !scope ||
      typeof scope !== 'object' ||
      (scope.kind !== 'match' && scope.kind !== 'campaign-session') ||
      typeof scope.id !== 'string' ||
      scope.id.length === 0
    ) {
      return null;
    }
  }
  return {
    playerId,
    issuedAt,
    expiresAt,
    publicKey,
    signature,
    homeSession: parsed.homeSession,
    ...(scope !== undefined
      ? { scope: { kind: scope.kind, id: scope.id } }
      : {}),
  };
}

// Inlined mirror of packages/play/src/lib/multiplayer/socketCredentialProtocol.ts.
// This file is plain CommonJS and cannot import the
// TypeScript module, so the constants and the decode are duplicated
// here and pinned by a test that reads BOTH files.
const WS_PROTOCOL_VERSION = 'mekstation.v1';
const WS_CREDENTIAL_PREFIX = 'mekstation.token.';
const WS_SIGN_IN_REFUSED = 4401;

/** Reverse the base64url transform applied to the wire token. */
function fromBase64Url(base64url) {
  const restored = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const remainder = restored.length % 4;
  if (remainder === 0 || remainder === 1) return restored;
  return restored + '='.repeat(4 - remainder);
}

/**
 * Pull the wire token out of `Sec-WebSocket-Protocol`. Returns null
 * when no credential subprotocol was offered, which the caller must
 * treat as unauthenticated - never as allow.
 */
function readCredentialProtocol(header) {
  if (!header) return null;
  for (const raw of String(header).split(',')) {
    const entry = raw.trim();
    if (!entry.startsWith(WS_CREDENTIAL_PREFIX)) continue;
    const encoded = entry.slice(WS_CREDENTIAL_PREFIX.length);
    if (encoded.length === 0) return null;
    return fromBase64Url(encoded);
  }
  return null;
}

/**
 * Verify a wire-format token. Returns `{ ok: true, playerId }` on
 * success, or `{ ok: false, reason }` on failure.
 */
function verifyWireToken(
  wire,
  nowMs = Date.now(),
  expectedScope,
  sessionCurrent,
) {
  traceSocket('verify start');
  const token = decodeWireToken(wire);
  if (!token) return { ok: false, reason: 'malformed' };
  // A home credential is usable only on an upgrade checked by the door.
  if (token.homeSession !== undefined && (!sessionCurrent || !sessionCurrent()))
    return { ok: false, reason: 'scope-mismatch' };
  traceSocket(`verify decoded playerId=${token.playerId}`);

  const expiresMs = Date.parse(token.expiresAt);
  if (!Number.isFinite(expiresMs)) return { ok: false, reason: 'malformed' };
  if (expiresMs <= nowMs) return { ok: false, reason: 'expired' };

  const issuedMs = Date.parse(token.issuedAt);
  if (!Number.isFinite(issuedMs)) return { ok: false, reason: 'malformed' };
  if (issuedMs > nowMs + CLOCK_DRIFT_MS) {
    return { ok: false, reason: 'clock-drift' };
  }
  if (issuedMs > expiresMs) return { ok: false, reason: 'malformed' };

  let publicKeyBytes;
  let signatureBytes;
  try {
    publicKeyBytes = new Uint8Array(Buffer.from(token.publicKey, 'base64'));
    signatureBytes = new Uint8Array(Buffer.from(token.signature, 'base64'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  traceSocket(
    `verify bytes publicKey=${publicKeyBytes.length} signature=${signatureBytes.length}`,
  );
  const derivedId = deriveServerPlayerId(publicKeyBytes);
  if (!derivedId || derivedId !== token.playerId) {
    return { ok: false, reason: 'pid-mismatch' };
  }

  const payload = canonicalPayload(
    token.playerId,
    token.issuedAt,
    token.expiresAt,
    token.scope,
    token.homeSession,
  );
  const payloadBytes = Buffer.from(payload, 'utf8');
  let verified = false;
  try {
    traceSocket('verify create public key');
    const key = createEd25519PublicKey(publicKeyBytes);
    traceSocket('verify signature');
    verified = verifySignature(
      null,
      payloadBytes,
      key,
      Buffer.from(signatureBytes),
    );
  } catch {
    return { ok: false, reason: 'bad-signature' };
  }
  traceSocket(`verify complete ok=${verified}`);
  if (!verified) return { ok: false, reason: 'bad-signature' };

  // A token with no scope is still accepted when expectedScope was
  // passed — transition residual; cutover is future work (reject
  // scopeless socket tokens).
  if (token.scope) {
    if (!expectedScope) return { ok: false, reason: 'scope-unchecked' };
    if (
      token.scope.kind !== expectedScope.kind ||
      token.scope.id !== expectedScope.id
    ) {
      return { ok: false, reason: 'scope-mismatch' };
    }
  }

  return { ok: true, playerId: token.playerId };
}

exports.canonicalPayload = canonicalPayload;
exports.WS_PROTOCOL_VERSION = WS_PROTOCOL_VERSION;
exports.WS_SIGN_IN_REFUSED = WS_SIGN_IN_REFUSED;
exports.readCredentialProtocol = readCredentialProtocol;
exports.traceSocket = traceSocket;
exports.verifyWireToken = verifyWireToken;
