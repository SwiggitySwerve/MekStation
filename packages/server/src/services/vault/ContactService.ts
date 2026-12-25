/**
 * Contact Service
 *
 * Handles contact management including adding, updating, and removing contacts.
 * Provides validation and lookup by friend code.
 */

import type {
  IContact,
  IAddContactOptions,
  IAddContactResult,
} from '@/types/vault';

import { createSingleton } from '@/services/core/createSingleton';
import {
  isValidFriendCode,
  decodeFriendCode,
} from '@/services/vault/IdentityService';

import {
  type ContactRepository,
  getContactRepository,
} from './ContactRepository';
import { getIdentityRepository } from './IdentityRepository';

// =============================================================================
// Types
// =============================================================================

// =============================================================================
// Service
// =============================================================================

/**
 * Service for managing vault contacts
 */
export class ContactService {
  private repository: ContactRepository;

  constructor(repository?: ContactRepository) {
    this.repository = repository ?? getContactRepository();
  }

  /**
   * Add a new contact by friend code
   */
  readonly addContact = async (
    options: IAddContactOptions,
  ): Promise<IAddContactResult> => {
    const { friendCode, nickname, notes, trusted } = options;

    // Validate friend code format
    if (!isValidFriendCode(friendCode)) {
      return {
        success: false,
        error: {
          message: 'Invalid friend code format',
          errorCode: 'INVALID_CODE' as const,
        },
      };
    }

    // Check if adding self
    try {
      const identityRepo = getIdentityRepository();
      const identity = await identityRepo.getActive();
      if (
        identity &&
        identity.friendCode.toUpperCase() === friendCode.toUpperCase()
      ) {
        return {
          success: false,
          error: {
            message: 'Cannot add yourself as a contact',
            errorCode: 'SELF_ADD' as const,
          },
        };
      }
    } catch {
      // Identity not initialized, allow adding contact
    }

    // Check if contact already exists
    const existing = await this.repository.getByFriendCode(
      friendCode.toUpperCase(),
    );
    if (existing) {
      return {
        success: false,
        error: {
          message: 'Contact already exists',
          errorCode: 'ALREADY_EXISTS' as const,
        },
      };
    }

    // Derive public key prefix from friend code
    let publicKeyPrefix: string;
    try {
      const decoded = decodeFriendCode(friendCode);
      // Store the decoded prefix as hex for now
      // In a real P2P scenario, we'd fetch the full public key via discovery
      publicKeyPrefix = Array.from(decoded)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch (_err) {
      return {
        success: false,
        error: {
          message: 'Failed to decode friend code',
          errorCode: 'INVALID_CODE' as const,
        },
      };
    }

    // Create the contact
    // Note: displayName defaults to friend code until we get actual info from peer
    const contact = await this.repository.create({
      friendCode: friendCode.toUpperCase(),
      publicKey: publicKeyPrefix, // Partial key from friend code
      nickname: nickname ?? null,
      displayName: friendCode.toUpperCase(), // Default to friend code
      avatar: null,
      lastSeenAt: null,
      isTrusted: trusted ?? false,
      notes: notes ?? null,
    });

    return {
      success: true,
      data: { contact },
    };
  };

  /**
   * Get all contacts
   */
  readonly getAllContacts = async (): Promise<IContact[]> => {
    return this.repository.getAll();
  };

  /**
   * Get contact by ID
   */
  readonly getContact = async (id: string): Promise<IContact | null> => {
    return this.repository.getById(id);
  };

  /**
   * Update contact nickname
   */
  readonly setNickname = async (
    id: string,
    nickname: string | null,
  ): Promise<boolean> => {
    return this.repository.updateNickname(id, nickname?.trim() || null);
  };

  /**
   * Update contact trust status
   */
  readonly setTrusted = async (
    id: string,
    isTrusted: boolean,
  ): Promise<boolean> => {
    return this.repository.updateTrusted(id, isTrusted);
  };

  /**
   * Update contact notes
   */
  readonly setNotes = async (
    id: string,
    notes: string | null,
  ): Promise<boolean> => {
    return this.repository.updateNotes(id, notes?.trim() || null);
  };

  /**
   * Remove a contact
   */
  readonly removeContact = async (id: string): Promise<boolean> => {
    return this.repository.delete(id);
  };
}

// =============================================================================
// Singleton
// =============================================================================

const contactServiceFactory = createSingleton(() => new ContactService());

export function getContactService(): ContactService {
  return contactServiceFactory.get();
}
