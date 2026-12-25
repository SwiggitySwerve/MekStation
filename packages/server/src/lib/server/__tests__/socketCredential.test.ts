/**
 * @jest-environment node
 */
/**
 * `socketCredential.js` verifies the socket upgrade's token in plain
 * CommonJS. These rows hold it to the answers of `auth.ts`.
 */

import { issuePlayerToken } from '@/lib/multiplayer/client/issuePlayerToken';
import { verifyPlayerToken } from '@/lib/multiplayer/server/auth';
import { generateKeyPair } from '@/services/vault/IdentityService';

const { verifyWireToken } = jest.requireActual<{
  verifyWireToken: (wire: string, nowMs: number) => unknown;
}>('../socketCredential.js');

describe('socket credential verification', () => {
  it('refuses a token issued after it expires, as auth.ts does', async () => {
    const keys = await generateKeyPair();
    const now = Date.now();
    // Issued 9 seconds ahead, inside the clock allowance, to end at 5.
    const token = await issuePlayerToken(
      {
        publicKey: Buffer.from(keys.publicKey).toString('base64'),
        privateKey: Buffer.from(keys.privateKey).toString('base64'),
      } as Parameters<typeof issuePlayerToken>[0],
      { nowMs: now + 9_000, ttlMs: -4_000 },
    );
    const wire = Buffer.from(JSON.stringify(token)).toString('base64');
    const refused = { ok: false, reason: 'malformed' };

    await expect(verifyPlayerToken(token, now)).resolves.toEqual(refused);
    expect(verifyWireToken(wire, now)).toEqual(refused);
  });
});
