/**
 * Tests for /api/vault/identity/unlock endpoint
 *
 * Tests identity unlock operations:
 * - POST: Verify password and return public identity
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import handler from '@/pages/api/vault/identity/unlock';

import { parseApiResponse, parseErrorResponse } from '../apiTestHelpers';
import { mockStoredIdentity } from './storedIdentity.test-helpers';

// The unlock route refuses a request that is not same-host (API-SAME-HOST-1).
const LOOPBACK = { host: '127.0.0.1:3001' };

// =============================================================================
// Mocks
// =============================================================================

const mockGetActive = jest.fn<Promise<unknown>, unknown[]>();
const mockUnlockIdentity = jest.fn<Promise<unknown>, unknown[]>();

jest.mock('@/services/vault/IdentityRepository', () => ({
  getIdentityRepository: () => ({
    getActive: mockGetActive,
  }),
}));

jest.mock('@/services/vault/IdentityService', () => ({
  ...jest.requireActual('@/services/vault/IdentityService'),
  unlockIdentity: (...args: unknown[]): Promise<unknown> =>
    mockUnlockIdentity(...args),
}));

// =============================================================================
// Test Data
// =============================================================================

const avatarIdentity = { ...mockStoredIdentity, avatar: 'test-avatar' };

const mockUnlockedIdentity = {
  ...avatarIdentity,
  privateKey: 'decrypted-private-key',
};

// =============================================================================
// Tests
// =============================================================================

describe('/api/vault/identity/unlock', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Method Validation', () => {
    it('should reject GET requests', async () => {
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        headers: LOOPBACK,
        method: 'GET',
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(405);
      expect(res._getJSONData()).toEqual({ error: 'Method not allowed' });
    });

    it('should set Allow header for 405 responses', async () => {
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        headers: LOOPBACK,
        method: 'DELETE',
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(405);
      expect(res.getHeader('Allow')).toEqual(['POST']);
    });
  });

  describe('POST - Unlock Identity', () => {
    /** Unlocks with the right password and returns the 200 response. */
    async function unlockSuccessfully() {
      mockGetActive.mockResolvedValue(avatarIdentity);
      mockUnlockIdentity.mockResolvedValue(mockUnlockedIdentity);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        headers: LOOPBACK,
        method: 'POST',
        body: {
          password: 'correctPassword',
        },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(200);
      return res;
    }

    it('should unlock identity with correct password', async () => {
      const res = await unlockSuccessfully();

      const data = parseApiResponse<{
        success: boolean;
        publicIdentity: unknown;
      }>(res);

      expect(data.success).toBe(true);
      expect(data.publicIdentity).toEqual({
        displayName: avatarIdentity.displayName,
        publicKey: avatarIdentity.publicKey,
        friendCode: avatarIdentity.friendCode,
        avatar: avatarIdentity.avatar,
      });
    });

    it('should not expose private key in unlock response', async () => {
      const res = await unlockSuccessfully();

      const rawData = JSON.stringify(res._getData());
      expect(rawData).not.toContain('privateKey');
      expect(rawData).not.toContain('encryptedPrivateKey');
      expect(rawData).not.toContain('decrypted-private-key');
    });

    it('should reject missing password', async () => {
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        headers: LOOPBACK,
        method: 'POST',
        body: {},
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(400);
      expect(res._getJSONData()).toEqual({ error: 'Password is required' });
    });

    it('should reject non-string password', async () => {
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        headers: LOOPBACK,
        method: 'POST',
        body: {
          password: 12345,
        },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(400);
      const data = parseErrorResponse(res);
      expect(data.error).toContain('Password is required');
    });

    it('should return 404 if no identity found', async () => {
      mockGetActive.mockResolvedValue(null);

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        headers: LOOPBACK,
        socket: { remoteAddress: '127.0.0.1' } as never,
        method: 'POST',
        body: {
          password: 'somePassword',
        },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(404);
      expect(res._getJSONData()).toEqual({ error: 'No identity found' });
    });

    it('should return 401 for wrong password', async () => {
      mockGetActive.mockResolvedValue(avatarIdentity);
      mockUnlockIdentity.mockRejectedValue(new Error('Decryption failed'));

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        headers: LOOPBACK,
        method: 'POST',
        body: {
          password: 'wrongPassword',
        },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(401);
      expect(res._getJSONData()).toEqual({ error: 'Invalid password' });
    });

    it('should handle repository errors', async () => {
      mockGetActive.mockRejectedValue(new Error('Database connection failed'));

      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        headers: LOOPBACK,
        method: 'POST',
        body: {
          password: 'somePassword',
        },
      });

      await handler(req, res);

      expect(res._getStatusCode()).toBe(500);
      const data = parseErrorResponse(res);
      expect(data.error).toBe('Database connection failed');
    });
  });
});
