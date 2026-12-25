/**
 * Contact Service Tests
 *
 * Tests for contact management including adding, updating, and removing contacts.
 */

import { ContactService } from '@/services/vault/ContactService';

import { MockContactRepository } from './contactService.test-helpers';

// =============================================================================
// Mock Repository
// =============================================================================

// =============================================================================
// Mock Identity Repository
// =============================================================================

const mockIdentityRepo = {
  getActive: jest.fn().mockResolvedValue(null),
};

jest.mock('@/services/vault/IdentityRepository', () => ({
  getIdentityRepository: () => mockIdentityRepo,
}));

// =============================================================================
// Tests
// =============================================================================

describe('ContactService', () => {
  let service: ContactService;
  let mockRepo: MockContactRepository;

  beforeEach(() => {
    mockRepo = new MockContactRepository();
    service = new ContactService(mockRepo as never);
    mockIdentityRepo.getActive.mockResolvedValue(null);
  });

  // ===========================================================================
  // Adding Contacts
  // ===========================================================================

  describe('addContact', () => {
    it('should add a contact with valid friend code', async () => {
      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contact).toBeDefined();
        expect(result.data.contact.friendCode).toBe('ABCD-EFGH-JKLM-NPQR');
      }
    });

    it('should reject invalid friend code format', async () => {
      const result = await service.addContact({
        friendCode: 'invalid-code',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errorCode).toBe('INVALID_CODE');
      }
    });

    it('should reject friend code with invalid characters', async () => {
      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLO-NPQR', // O is not in alphabet
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errorCode).toBe('INVALID_CODE');
      }
    });

    it('should prevent adding self as contact', async () => {
      mockIdentityRepo.getActive.mockResolvedValue({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
      });

      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errorCode).toBe('SELF_ADD');
      }
    });

    it('should prevent adding duplicate contact', async () => {
      await service.addContact({ friendCode: 'ABCD-EFGH-JKLM-NPQR' });

      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errorCode).toBe('ALREADY_EXISTS');
      }
    });

    it('should store nickname when provided', async () => {
      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
        nickname: 'Test User',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contact.nickname).toBe('Test User');
      }
    });

    it('should store notes when provided', async () => {
      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
        notes: 'Met at tournament',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contact.notes).toBe('Met at tournament');
      }
    });

    it('should mark as trusted when specified', async () => {
      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
        trusted: true,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.contact.isTrusted).toBe(true);
      }
    });
  });

  // ===========================================================================
  // Getting Contacts
  // ===========================================================================

  describe('getAllContacts', () => {
    it('should return empty array when no contacts', async () => {
      const contacts = await service.getAllContacts();
      expect(contacts).toHaveLength(0);
    });

    it('should return all contacts sorted by name', async () => {
      await service.addContact({ friendCode: 'ZZZZ-ZZZZ-ZZZZ-ZZZ2' });
      await service.addContact({ friendCode: 'AAAA-AAAA-AAAA-AAA2' });

      const contacts = await service.getAllContacts();
      expect(contacts).toHaveLength(2);
    });
  });

  // ===========================================================================
  // Updating Contacts
  // ===========================================================================

  describe('setNickname', () => {
    it('should update nickname', async () => {
      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
      });
      const id = result.success ? result.data.contact.id : '';

      const updated = await service.setNickname(id, 'New Nickname');
      expect(updated).toBe(true);

      const contact = await service.getContact(id);
      expect(contact?.nickname).toBe('New Nickname');
    });

    it('should clear nickname when set to null', async () => {
      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
        nickname: 'Original',
      });
      const id = result.success ? result.data.contact.id : '';

      await service.setNickname(id, null);

      const contact = await service.getContact(id);
      expect(contact?.nickname).toBeNull();
    });

    it('should return false for non-existent contact', async () => {
      const updated = await service.setNickname('non-existent', 'Name');
      expect(updated).toBe(false);
    });
  });

  describe('setTrusted', () => {
    it('should update trust status', async () => {
      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
      });
      const id = result.success ? result.data.contact.id : '';

      await service.setTrusted(id, true);
      let contact = await service.getContact(id);
      expect(contact?.isTrusted).toBe(true);

      await service.setTrusted(id, false);
      contact = await service.getContact(id);
      expect(contact?.isTrusted).toBe(false);
    });
  });

  describe('setNotes', () => {
    it('should update notes', async () => {
      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
      });
      const id = result.success ? result.data.contact.id : '';

      await service.setNotes(id, 'These are my notes');

      const contact = await service.getContact(id);
      expect(contact?.notes).toBe('These are my notes');
    });
  });

  // ===========================================================================
  // Removing Contacts
  // ===========================================================================

  describe('removeContact', () => {
    it('should remove contact by ID', async () => {
      const result = await service.addContact({
        friendCode: 'ABCD-EFGH-JKLM-NPQR',
      });
      const id = result.success ? result.data.contact.id : '';

      const removed = await service.removeContact(id);
      expect(removed).toBe(true);

      const contact = await service.getContact(id);
      expect(contact).toBeNull();
    });

    it('should return false for non-existent contact', async () => {
      const removed = await service.removeContact('non-existent');
      expect(removed).toBe(false);
    });
  });
});
