/** The mocked SQLite, stored row and crypto that the ShareLinkRepository test files share. */

import type { IStoredShareLink } from '@/types/vault';

import {
  ShareLinkRepository,
  resetShareLinkRepository,
} from '@/services/vault/ShareLinkRepository';

const createMockStatement = () => ({
  run: jest.fn().mockReturnValue({ changes: 1 }),
  get: jest.fn().mockReturnValue(undefined),
  all: jest.fn().mockReturnValue([]),
});

export const mockDb = {
  exec: jest.fn(),
  prepare: jest.fn().mockReturnValue(createMockStatement()),
};

export const mockSQLiteService = {
  initialize: jest.fn().mockResolvedValue(undefined),
  getDatabase: jest.fn().mockReturnValue(mockDb),
};

const originalCrypto = global.crypto;

export function createMockStoredLink(
  overrides: Partial<IStoredShareLink> = {},
): IStoredShareLink {
  return {
    id: 'link-test-id',
    token: 'test-token-abc123',
    scope_type: 'item',
    scope_id: 'unit-123',
    scope_category: null,
    level: 'read',
    expires_at: null,
    max_uses: null,
    use_count: 0,
    created_at: '2024-01-01T00:00:00.000Z',
    label: null,
    is_active: 1,
    ...overrides,
  };
}

/** A new repository on a new statement, with a fixed id and the random bytes of `byteAt`. */
export function createShareLinkTestSubject(
  byteAt: (index: number) => number = (index) => index % 256,
) {
  jest.clearAllMocks();
  resetShareLinkRepository();

  const mockStatement = createMockStatement();
  mockDb.prepare.mockReturnValue(mockStatement);

  const repository = new ShareLinkRepository();

  global.crypto = {
    ...originalCrypto,
    randomUUID: jest.fn().mockReturnValue('test-uuid-12345678'),
    getRandomValues: jest.fn((arr: Uint8Array) => {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = byteAt(i);
      }
      return arr;
    }),
  } as Crypto;

  return { repository, mockStatement };
}

export function restoreCrypto(): void {
  global.crypto = originalCrypto;
}
