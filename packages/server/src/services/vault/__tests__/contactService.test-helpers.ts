import type { IContact } from '@/types/vault';

export class MockContactRepository {
  private contacts: Map<string, IContact> = new Map();
  private idCounter = 0;

  create = async (
    contact: Omit<IContact, 'id' | 'addedAt'>,
  ): Promise<IContact> => {
    const id = `contact-mock-${++this.idCounter}`;
    const addedAt = new Date().toISOString();
    const newContact: IContact = {
      id,
      friendCode: contact.friendCode,
      publicKey: contact.publicKey,
      nickname: contact.nickname,
      displayName: contact.displayName,
      avatar: contact.avatar,
      addedAt,
      lastSeenAt: contact.lastSeenAt,
      isTrusted: contact.isTrusted,
      notes: contact.notes,
    };
    this.contacts.set(id, newContact);
    return newContact;
  };

  getById = async (id: string): Promise<IContact | null> => {
    return this.contacts.get(id) || null;
  };

  getByFriendCode = async (friendCode: string): Promise<IContact | null> => {
    return (
      Array.from(this.contacts.values()).find(
        (c) => c.friendCode.toUpperCase() === friendCode.toUpperCase(),
      ) || null
    );
  };

  getAll = async (): Promise<IContact[]> => {
    return Array.from(this.contacts.values()).sort((a, b) => {
      const nameA = a.nickname || a.displayName;
      const nameB = b.nickname || b.displayName;
      return nameA.localeCompare(nameB);
    });
  };

  updateNickname = async (
    id: string,
    nickname: string | null,
  ): Promise<boolean> => {
    const contact = this.contacts.get(id);
    if (!contact) return false;
    contact.nickname = nickname;
    return true;
  };

  updateTrusted = async (id: string, isTrusted: boolean): Promise<boolean> => {
    const contact = this.contacts.get(id);
    if (!contact) return false;
    contact.isTrusted = isTrusted;
    return true;
  };

  updateNotes = async (id: string, notes: string | null): Promise<boolean> => {
    const contact = this.contacts.get(id);
    if (!contact) return false;
    contact.notes = notes;
    return true;
  };

  delete = async (id: string): Promise<boolean> => {
    return this.contacts.delete(id);
  };

  // Helper to reset for tests
  clear = (): void => {
    this.contacts.clear();
    this.idCounter = 0;
  };
}
