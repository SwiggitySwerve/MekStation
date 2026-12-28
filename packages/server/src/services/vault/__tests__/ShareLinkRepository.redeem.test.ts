import type { ShareLinkRepository } from '@/services/vault/ShareLinkRepository';

import {
  createMockStoredLink,
  createShareLinkTestSubject,
  mockDb,
  mockSQLiteService,
  restoreCrypto,
} from './shareLinkRepository.test-helpers';

jest.mock('@/services/persistence', () => ({
  getSQLiteService: () => mockSQLiteService,
}));

describe('ShareLinkRepository', () => {
  let repository: ShareLinkRepository;
  let mockStatement: ReturnType<
    typeof createShareLinkTestSubject
  >['mockStatement'];

  beforeEach(() => {
    ({ repository, mockStatement } = createShareLinkTestSubject());
  });

  afterEach(restoreCrypto);

  describe('redeem', () => {
    it('should successfully redeem a valid link', async () => {
      mockStatement.run.mockReturnValue({ changes: 1 });
      const updatedLink = createMockStoredLink({ use_count: 1 });
      mockStatement.get.mockReturnValue(updatedLink);

      const result = await repository.redeem('valid-token');

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.link).toBeDefined();
        expect(result.data.link.useCount).toBe(1);
      }
    });

    it('should return NOT_FOUND error for non-existent token', async () => {
      mockStatement.run.mockReturnValue({ changes: 0 });
      mockStatement.get.mockReturnValue(undefined);

      const result = await repository.redeem('non-existent-token');

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errorCode).toBe('NOT_FOUND');
        expect(result.error.message).toContain('not found');
      }
    });

    it('should return INACTIVE error for deactivated link', async () => {
      mockStatement.run.mockReturnValue({ changes: 0 });
      const inactiveLink = createMockStoredLink({ is_active: 0 });
      mockStatement.get.mockReturnValue(inactiveLink);

      const result = await repository.redeem('inactive-token');

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errorCode).toBe('INACTIVE');
        expect(result.error.message).toContain('inactive');
      }
    });

    it('should return MAX_USES error when max uses reached', async () => {
      mockStatement.run.mockReturnValue({ changes: 0 });
      const maxedLink = createMockStoredLink({
        max_uses: 5,
        use_count: 5,
      });
      mockStatement.get.mockReturnValue(maxedLink);

      const result = await repository.redeem('maxed-token');

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errorCode).toBe('MAX_USES');
        expect(result.error.message).toContain('maximum uses');
      }
    });

    it('should use atomic update to prevent race conditions', async () => {
      mockStatement.run.mockReturnValue({ changes: 1 });
      const updatedLink = createMockStoredLink({ use_count: 1 });
      mockStatement.get.mockReturnValue(updatedLink);

      await repository.redeem('valid-token');

      expect(mockDb.prepare).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE vault_share_links'),
      );
      expect(mockDb.prepare).toHaveBeenCalledWith(
        expect.stringContaining('SET use_count = use_count + 1'),
      );
      expect(mockDb.prepare).toHaveBeenCalledWith(
        expect.stringContaining('WHERE token = ?'),
      );
      expect(mockDb.prepare).toHaveBeenCalledWith(
        expect.stringContaining('AND is_active = 1'),
      );
    });

    it('should return INVALID error when all validation conditions fail unexpectedly', async () => {
      mockStatement.run.mockReturnValue({ changes: 0 });
      // Link exists, is active, not expired, not maxed - but update still failed
      const validLink = createMockStoredLink({
        is_active: 1,
        expires_at: '2099-01-01T00:00:00.000Z',
        max_uses: 10,
        use_count: 0,
      });
      mockStatement.get.mockReturnValue(validLink);

      const result = await repository.redeem('valid-token');

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errorCode).toBe('INVALID');
      }
    });
  });

  describe('deactivate', () => {
    it('should deactivate an existing link', async () => {
      mockStatement.run.mockReturnValue({ changes: 1 });

      const result = await repository.deactivate('link-123');

      expect(result).toBe(true);
      expect(mockDb.prepare).toHaveBeenCalledWith(
        'UPDATE vault_share_links SET is_active = 0 WHERE id = ?',
      );
      expect(mockStatement.run).toHaveBeenCalledWith('link-123');
    });

    it('should return false when link does not exist', async () => {
      mockStatement.run.mockReturnValue({ changes: 0 });

      const result = await repository.deactivate('non-existent');

      expect(result).toBe(false);
    });
  });

  describe('reactivate', () => {
    it('should reactivate an existing link', async () => {
      mockStatement.run.mockReturnValue({ changes: 1 });

      const result = await repository.reactivate('link-123');

      expect(result).toBe(true);
      expect(mockDb.prepare).toHaveBeenCalledWith(
        'UPDATE vault_share_links SET is_active = 1 WHERE id = ?',
      );
      expect(mockStatement.run).toHaveBeenCalledWith('link-123');
    });

    it('should return false when link does not exist', async () => {
      mockStatement.run.mockReturnValue({ changes: 0 });

      const result = await repository.reactivate('non-existent');

      expect(result).toBe(false);
    });
  });

  describe('updateLabel', () => {
    it('should update the label', async () => {
      mockStatement.run.mockReturnValue({ changes: 1 });

      const result = await repository.updateLabel('link-123', 'New Label');

      expect(result).toBe(true);
      expect(mockDb.prepare).toHaveBeenCalledWith(
        'UPDATE vault_share_links SET label = ? WHERE id = ?',
      );
      expect(mockStatement.run).toHaveBeenCalledWith('New Label', 'link-123');
    });

    it('should clear the label with null', async () => {
      mockStatement.run.mockReturnValue({ changes: 1 });

      const result = await repository.updateLabel('link-123', null);

      expect(result).toBe(true);
      expect(mockStatement.run).toHaveBeenCalledWith(null, 'link-123');
    });

    it('should return false when link does not exist', async () => {
      mockStatement.run.mockReturnValue({ changes: 0 });

      const result = await repository.updateLabel('non-existent', 'Label');

      expect(result).toBe(false);
    });
  });

  describe('updateExpiry', () => {
    it('should return false when link does not exist', async () => {
      mockStatement.run.mockReturnValue({ changes: 0 });

      const result = await repository.updateExpiry(
        'non-existent',
        '2025-01-01T00:00:00.000Z',
      );

      expect(result).toBe(false);
    });
  });

  describe('updateMaxUses', () => {
    it('should return false when link does not exist', async () => {
      mockStatement.run.mockReturnValue({ changes: 0 });

      const result = await repository.updateMaxUses('non-existent', 10);

      expect(result).toBe(false);
    });
  });

  describe('delete', () => {
    it('should delete an existing link', async () => {
      mockStatement.run.mockReturnValue({ changes: 1 });

      const result = await repository.delete('link-123');

      expect(result).toBe(true);
      expect(mockDb.prepare).toHaveBeenCalledWith(
        'DELETE FROM vault_share_links WHERE id = ?',
      );
      expect(mockStatement.run).toHaveBeenCalledWith('link-123');
    });

    it('should return false when link does not exist', async () => {
      mockStatement.run.mockReturnValue({ changes: 0 });

      const result = await repository.delete('non-existent');

      expect(result).toBe(false);
    });
  });
});
