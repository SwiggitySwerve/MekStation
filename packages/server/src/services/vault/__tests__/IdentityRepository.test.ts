import type { IStoredIdentity, IEncryptedData } from '@/types/vault';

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
  transaction: jest.fn((callback: () => void) => ({
    immediate: jest.fn(callback),
  })),
};

const mockSQLiteService = {
  initialize: jest.fn().mockResolvedValue(undefined),
  getDatabase: jest.fn().mockReturnValue(mockDb),
};

jest.mock('@/services/persistence', () => ({
  getSQLiteService: () => mockSQLiteService,
}));

const createMockEncryptedData = (
  overrides: Partial<IEncryptedData> = {},
): IEncryptedData => ({
  ciphertext: 'encrypted-private-key-base64',
  iv: 'initialization-vector-base64',
  salt: 'salt-base64',
  algorithm: 'AES-GCM-256',
  ...overrides,
});

const createMockStoredIdentity = (
  overrides: Partial<IStoredIdentity> = {},
): IStoredIdentity => ({
  id: 'identity-test-123',
  displayName: 'Test User',
  publicKey: 'public-key-base64',
  encryptedPrivateKey: createMockEncryptedData(),
  friendCode: 'ABCD-EFGH-JKLM-NPQR',
  createdAt: '2024-01-01T00:00:00.000Z',
  avatar: undefined,
  ...overrides,
});

const createMockStoredIdentityRow = (
  overrides: Partial<StoredIdentityRow> = {},
): StoredIdentityRow => ({
  id: 'identity-test-123',
  display_name: 'Test User',
  public_key: 'public-key-base64',
  encrypted_private_key: JSON.stringify(createMockEncryptedData()),
  friend_code: 'ABCD-EFGH-JKLM-NPQR',
  created_at: '2024-01-01T00:00:00.000Z',
  avatar: null,
  is_active: 1,
  ...overrides,
});

// Access internal module state for reset
function resetIdentityRepository(): void {
  // Reset is handled by jest.clearAllMocks()
}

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

  describe('initialize', () => {
    it('should create required columns', async () => {
      await repository.initialize();

      expect(mockDb.exec).toHaveBeenCalledWith(
        expect.stringContaining('id TEXT PRIMARY KEY'),
      );
      expect(mockDb.exec).toHaveBeenCalledWith(
        expect.stringContaining('display_name TEXT NOT NULL'),
      );
      expect(mockDb.exec).toHaveBeenCalledWith(
        expect.stringContaining('public_key TEXT NOT NULL'),
      );
      expect(mockDb.exec).toHaveBeenCalledWith(
        expect.stringContaining('encrypted_private_key TEXT NOT NULL'),
      );
      expect(mockDb.exec).toHaveBeenCalledWith(
        expect.stringContaining('friend_code TEXT NOT NULL UNIQUE'),
      );
      expect(mockDb.exec).toHaveBeenCalledWith(
        expect.stringContaining('created_at TEXT NOT NULL'),
      );
      expect(mockDb.exec).toHaveBeenCalledWith(
        expect.stringContaining('avatar TEXT'),
      );
      expect(mockDb.exec).toHaveBeenCalledWith(
        expect.stringContaining('is_active INTEGER DEFAULT 0'),
      );
    });

    it('should only initialize once', async () => {
      await repository.initialize();
      await repository.initialize();
      await repository.initialize();

      expect(mockSQLiteService.initialize).toHaveBeenCalledTimes(1);
      expect(mockDb.exec).toHaveBeenCalledTimes(1);
    });
  });

  describe('save', () => {
    it('should save a new identity', async () => {
      const identity = createMockStoredIdentity();

      await repository.save(identity);

      expect(mockDb.prepare).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO vault_identities'),
      );
      expect(mockStatement.run).toHaveBeenCalledWith(
        identity.id,
        identity.displayName,
        identity.publicKey,
        JSON.stringify(identity.encryptedPrivateKey),
        identity.friendCode,
        identity.createdAt,
        null, // avatar
        1, // is_active = 1 by default
      );
    });

    it('should save identity with avatar', async () => {
      const identity = createMockStoredIdentity({ avatar: 'avatar-url-123' });

      await repository.save(identity);

      expect(mockStatement.run).toHaveBeenCalledWith(
        identity.id,
        identity.displayName,
        identity.publicKey,
        JSON.stringify(identity.encryptedPrivateKey),
        identity.friendCode,
        identity.createdAt,
        'avatar-url-123',
        1,
      );
    });
  });

  describe('getActive', () => {
    it('should return active identity when exists', async () => {
      const storedRow = createMockStoredIdentityRow({ is_active: 1 });
      mockStatement.get.mockReturnValue(storedRow);

      const result = await repository.getActive();

      expect(mockDb.prepare).toHaveBeenCalledWith(
        expect.stringContaining("WHERE encrypted_private_key <> '{}'"),
      );
      expect(result).not.toBeNull();
      expect(result?.id).toBe('identity-test-123');
      expect(result?.displayName).toBe('Test User');
    });

    it('should return null when no active identity', async () => {
      mockStatement.get.mockReturnValue(undefined);

      const result = await repository.getActive();

      expect(result).toBeNull();
    });

    it('should convert avatar null to undefined', async () => {
      const storedRow = createMockStoredIdentityRow({ avatar: null });
      mockStatement.get.mockReturnValue(storedRow);

      const result = await repository.getActive();

      expect(result?.avatar).toBeUndefined();
    });
  });

  describe('getById', () => {
    it('should return identity when found', async () => {
      const storedRow = createMockStoredIdentityRow();
      mockStatement.get.mockReturnValue(storedRow);

      const result = await repository.getById('identity-test-123');

      expect(mockDb.prepare).toHaveBeenCalledWith(
        'SELECT * FROM vault_identities WHERE id = ?',
      );
      expect(mockStatement.get).toHaveBeenCalledWith('identity-test-123');
      expect(result?.id).toBe('identity-test-123');
    });

    it('should return null when identity not found', async () => {
      mockStatement.get.mockReturnValue(undefined);

      const result = await repository.getById('non-existent');

      expect(result).toBeNull();
    });
  });

  describe('getAll', () => {
    it('should return all identities sorted by created_at DESC', async () => {
      const rows = [
        createMockStoredIdentityRow({
          id: 'id-1',
          created_at: '2024-03-01T00:00:00.000Z',
        }),
        createMockStoredIdentityRow({
          id: 'id-2',
          created_at: '2024-02-01T00:00:00.000Z',
        }),
        createMockStoredIdentityRow({
          id: 'id-3',
          created_at: '2024-01-01T00:00:00.000Z',
        }),
      ];
      mockStatement.all.mockReturnValue(rows);

      const result = await repository.getAll();

      expect(mockDb.prepare).toHaveBeenCalledWith(
        'SELECT * FROM vault_identities ORDER BY created_at DESC',
      );
      expect(result).toHaveLength(3);
      expect(result[0].id).toBe('id-1');
    });

    it('should convert all rows correctly', async () => {
      const rows = [
        createMockStoredIdentityRow({ avatar: 'avatar1' }),
        createMockStoredIdentityRow({ id: 'id-2', avatar: null }),
      ];
      mockStatement.all.mockReturnValue(rows);

      const result = await repository.getAll();

      expect(result[0].avatar).toBe('avatar1');
      expect(result[1].avatar).toBeUndefined();
    });
  });

  describe('setActive', () => {
    it('should deactivate all identities then activate specified one', async () => {
      await repository.setActive('identity-123');

      expect(mockDb.exec).toHaveBeenCalledWith(
        'UPDATE vault_identities SET is_active = 0',
      );
      expect(mockDb.prepare).toHaveBeenCalledWith(
        'UPDATE vault_identities SET is_active = 1 WHERE id = ?',
      );
      expect(mockStatement.run).toHaveBeenCalledWith('identity-123');
      expect(mockDb.transaction).toHaveBeenCalledTimes(1);
      expect(
        mockDb.transaction.mock.results[0].value.immediate,
      ).toHaveBeenCalledTimes(1);
    });

    it('should initialize before setting active', async () => {
      await repository.setActive('identity-123');

      expect(mockSQLiteService.initialize).toHaveBeenCalled();
    });
  });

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
    it.each([true, false])('agrees with getActive: %p', async (exists) => {
      mockStatement.get.mockReturnValue(
        exists
          ? { id: 'identity-123', encrypted_private_key: '{}' }
          : undefined,
      );

      expect(await repository.hasIdentity()).toBe(exists);
      expect((await repository.getActive()) !== null).toBe(exists);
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
