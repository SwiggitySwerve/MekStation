/**
 * Round-trip integration test: client signs -> server verifies.
 *
 * This is the proof that the canonical signing payload, base64
 * encoding, and Ed25519 import/sign/verify pipeline are byte-identical
 * between the client (`issuePlayerToken`) and server
 * (`verifyPlayerToken`).
 */

import type { IVaultIdentity } from '@/types/vault';

import { verifyPlayerToken } from '@/lib/multiplayer/server/auth';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import { generateKeyPair } from '@/services/vault/IdentityService';

import { issuePlayerToken } from '../issuePlayerToken';

async function makeIdentity(): Promise<IVaultIdentity> {
  const kp = await generateKeyPair();
  return {
    id: 'identity-id',
    displayName: 'Round-trip Pilot',
    publicKey: Buffer.from(kp.publicKey).toString('base64'),
    privateKey: Buffer.from(kp.privateKey).toString('base64'),
    friendCode: 'AAAA-BBBB-CCCC-DDDD',
    createdAt: new Date().toISOString(),
  };
}

describe('issuePlayerToken (round-trip)', () => {
  it('produces a token the server accepts', async () => {
    const identity = await makeIdentity();
    const token = await issuePlayerToken(identity);
    // playerId must be deterministic from the embedded public key.
    const expectedId = derivePlayerId(
      new Uint8Array(Buffer.from(identity.publicKey, 'base64')),
    );
    expect(token.playerId).toBe(expectedId);

    const result = await verifyPlayerToken(token);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.playerId).toBe(token.playerId);
  });

  it('mints a match-scoped token the server accepts for that match', async () => {
    const identity = await makeIdentity();
    const scope = { kind: 'match' as const, id: 'match-live' };
    const token = await issuePlayerToken(identity, { scope });
    expect(token.scope).toEqual(scope);

    const accepted = await verifyPlayerToken(token, Date.now(), scope);
    expect(accepted.ok).toBe(true);

    const otherMatch = await verifyPlayerToken(token, Date.now(), {
      kind: 'match',
      id: 'match-other',
    });
    expect(otherMatch).toEqual({ ok: false, reason: 'scope-mismatch' });
  });
});
