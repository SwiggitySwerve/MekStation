/**
 * Identity Repository Tests
 *
 * Comprehensive tests for the IdentityRepository class covering
 * identity persistence, retrieval, and management operations.
 */

import type { IEncryptedData } from '@/types/vault';

import {
  IdentityRepository,
  getIdentityRepository,
} from '../IdentityRepository';

// =============================================================================
// Mock Setup
// =============================================================================

interface MockStatement {
  run: jest.Mock;
  get: jest.Mock;
  all: jest.Mock;
}

interface StoredIdentityRow {
  id: string;
  display_name: string;
  public_key: string;
  encrypted_private_key: string;
  friend_code: string;
  created_at: string;
  avatar: string | null;
  is_active: number;
}

const createMockStatement = (
  returnValue?: unknown,
  changes = 0,
): MockStatement => ({
  run: jest.fn().mockReturnValue({ changes }),
  get: jest.fn().mockReturnValue(returnValue),
  all: jest.fn().mockReturnValue(returnValue ?? []),
});

const mockDb = {
  exec: jest.fn(),
  prepare: jest.fn(),
};

const mockSQLiteService = {
  initialize: jest.fn().mockResolvedValue(undefined),
  getDatabase: jest.fn().mockReturnValue(mockDb),
};

jest.mock('@/services/persistence', () => ({
  getSQLiteService: () => mockSQLiteService,
}));

// =============================================================================
// Test Data Helpers
// =============================================================================

// =============================================================================
// Singleton Reset Helper
// =============================================================================

// Access internal module state for reset
function resetIdentityRepository(): void {
  // Reset is handled by jest.clearAllMocks()
}

// =============================================================================
// Tests
// =============================================================================

describe('IdentityRepository', () => {
  let repository: IdentityRepository;
  let mockStatement: MockStatement;

  beforeEach(() => {
    jest.clearAllMocks();
    resetIdentityRepository();
    repository = new IdentityRepository();

    mockStatement = createMockStatement();
    mockDb.prepare.mockReturnValue(mockStatement);
  });

  // ===========================================================================
  // Initialization
  // ===========================================================================

  describe('update', () => {
    it('should update display name only', async () => {
      await repository.update('identity-123', { displayName: 'New Name' });

      expect(mockDb.prepare).toHaveBeenCalledWith(
        'UPDATE vault_identities SET display_name = ? WHERE id = ?',
      );
      expect(mockStatement.run).toHaveBeenCalledWith(
        'New Name',
        'identity-123',
      );
    });

    it('should update avatar only', async () => {
      await repository.update('identity-123', { avatar: 'new-avatar' });

      expect(mockDb.prepare).toHaveBeenCalledWith(
        'UPDATE vault_identities SET avatar = ? WHERE id = ?',
      );
      expect(mockStatement.run).toHaveBeenCalledWith(
        'new-avatar',
        'identity-123',
      );
    });

    it('should update both display name and avatar', async () => {
      await repository.update('identity-123', {
        displayName: 'Updated Name',
        avatar: 'updated-avatar',
      });

      expect(mockDb.prepare).toHaveBeenCalledWith(
        'UPDATE vault_identities SET display_name = ?, avatar = ? WHERE id = ?',
      );
      expect(mockStatement.run).toHaveBeenCalledWith(
        'Updated Name',
        'updated-avatar',
        'identity-123',
      );
    });

    it('should handle empty string avatar as null', async () => {
      await repository.update('identity-123', { avatar: '' });

      expect(mockStatement.run).toHaveBeenCalledWith(null, 'identity-123');
    });

    it('should do nothing when no updates provided', async () => {
      await repository.update('identity-123', {});

      // prepare should only be called for initialization, not for update
      expect(mockDb.prepare).not.toHaveBeenCalledWith(
        expect.stringContaining('UPDATE vault_identities SET'),
      );
    });
  });

  describe('delete', () => {
    it('should delete identity by ID', async () => {
      await repository.delete('identity-123');

      expect(mockDb.prepare).toHaveBeenCalledWith(
        'DELETE FROM vault_identities WHERE id = ?',
      );
      expect(mockStatement.run).toHaveBeenCalledWith('identity-123');
    });

    it('should initialize before deleting', async () => {
      await repository.delete('identity-123');

      expect(mockSQLiteService.initialize).toHaveBeenCalled();
    });
  });

  describe('hasIdentity', () => {
    it('should return true when at least one identity exists', async () => {
      mockStatement.get.mockReturnValue({ count: 1 });

      const result = await repository.hasIdentity();

      expect(mockDb.prepare).toHaveBeenCalledWith(
        `SELECT COUNT(*) as count FROM vault_identities WHERE encrypted_private_key <> '{}'`,
      );
      expect(result).toBe(true);
    });

    it('should return true when multiple identities exist', async () => {
      mockStatement.get.mockReturnValue({ count: 5 });

      const result = await repository.hasIdentity();

      expect(result).toBe(true);
    });

    it('should return false when no identities exist', async () => {
      mockStatement.get.mockReturnValue({ count: 0 });

      const result = await repository.hasIdentity();

      expect(result).toBe(false);
    });
  });

  describe('getIdentityRepository', () => {
    it('should return singleton instance', () => {
      const instance1 = getIdentityRepository();
      const instance2 = getIdentityRepository();

      expect(instance1).toBe(instance2);
    });
  });

  describe('rowToIdentity conversion', () => {
    it('should correctly map all stored fields', async () => {
      const encryptedKey: IEncryptedData = {
        ciphertext: 'full-cipher',
        iv: 'full-iv',
        salt: 'full-salt',
        algorithm: 'AES-GCM-256',
      };

      const storedRow: StoredIdentityRow = {
        id: 'identity-full',
        display_name: 'Full Name',
        public_key: 'full-public-key',
        encrypted_private_key: JSON.stringify(encryptedKey),
        friend_code: 'FULL-CODE-FULL-CODE',
        created_at: '2024-06-15T12:00:00.000Z',
        avatar: 'full-avatar',
        is_active: 1,
      };
      mockStatement.get.mockReturnValue(storedRow);

      const result = await repository.getById('identity-full');

      expect(result).toEqual({
        id: 'identity-full',
        displayName: 'Full Name',
        publicKey: 'full-public-key',
        encryptedPrivateKey: encryptedKey,
        friendCode: 'FULL-CODE-FULL-CODE',
        createdAt: '2024-06-15T12:00:00.000Z',
        avatar: 'full-avatar',
      });
    });
  });
});
