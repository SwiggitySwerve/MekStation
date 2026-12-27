interface MockContact {
  id: string;
  friendCode: string;
  nickname: string | null;
  displayName: string;
}

export const mockContacts: Map<string, MockContact> = new Map();

jest.mock('../ContactRepository', () => ({
  getContactRepository: () => ({
    getByFriendCode: async (friendCode: string) => {
      return mockContacts.get(friendCode) ?? null;
    },
  }),
}));
