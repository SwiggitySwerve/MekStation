/**
 * Which permission levels, categories and shared items the vault routes
 * accept from a request, and that a refused one reaches no vault service.
 */

import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import folderShareRoute from '@/pages/api/vault/folders/[id]/share';
import bulkRoute from '@/pages/api/vault/permissions/bulk';
import shareLinkRoute from '@/pages/api/vault/share';
import sharedRoute from '@/pages/api/vault/shared';
import sharedItemRoute from '@/pages/api/vault/shared/[scope]/[id]';

const mockVault = {
  getFolder: jest.fn(),
  shareFolderWithContact: jest.fn(),
  shareFolderWithContacts: jest.fn(),
  shareItemsWithContact: jest.fn(),
  shareFolderContentsWithContact: jest.fn(),
  shareCategoryWithContact: jest.fn(),
  updateContactPermissionLevel: jest.fn(),
};
const mockShareLinks = { create: jest.fn() };
const mockPermissions = {
  getGrantsForGrantee: jest.fn(),
  getAllGrants: jest.fn(),
  revoke: jest.fn(),
};

jest.mock('@/services/vault/VaultService', () => ({
  getVaultService: () => mockVault,
}));
jest.mock('@/services/vault/ShareLinkService', () => ({
  getShareLinkService: () => mockShareLinks,
}));
jest.mock('@/services/vault/PermissionService', () => ({
  getPermissionService: () => mockPermissions,
}));
jest.mock('@/services/vault/IdentityRepository', () => ({
  getIdentityRepository: () => ({
    getActive: async () => ({ friendCode: 'SELF' }),
  }),
}));

async function send(
  route: NextApiHandler,
  method: 'GET' | 'POST' | 'DELETE',
  input: { query?: Record<string, string>; body?: Record<string, unknown> },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    ...input,
  });
  await route(req, res);
  return {
    status: res._getStatusCode(),
    body: res._getJSONData() as Record<string, unknown>,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockVault.getFolder.mockResolvedValue({ id: 'folder-1', name: 'Folder' });
  mockVault.shareFolderWithContact.mockResolvedValue(true);
  mockVault.shareFolderWithContacts.mockResolvedValue({
    success: 1,
    failed: 0,
  });
  mockVault.shareItemsWithContact.mockResolvedValue({ success: 1, failed: 0 });
  mockVault.shareFolderContentsWithContact.mockResolvedValue({
    folderShared: true,
    itemsShared: 1,
  });
  mockVault.updateContactPermissionLevel.mockResolvedValue(1);
  mockShareLinks.create.mockResolvedValue({
    success: true,
    link: { id: 'link-1' },
    url: 'mekstation://share/x',
  });
});

interface ILevelDoor {
  readonly send: (level: unknown) => ReturnType<typeof send>;
  /** What the vault is asked to do once the level is accepted. */
  readonly grant: jest.Mock;
}

const levelDoors: [string, ILevelDoor][] = [
  [
    'sharing a folder',
    {
      send: (level) =>
        send(folderShareRoute, 'POST', {
          query: { id: 'folder-1' },
          body: { contactFriendCode: 'FRND', level },
        }),
      grant: mockVault.shareFolderWithContact,
    },
  ],
  [
    'sharing items in bulk',
    {
      send: (level) =>
        send(bulkRoute, 'POST', {
          body: {
            operation: 'share_items_with_contact',
            items: [{ itemId: 'unit-1', itemType: 'unit' }],
            contactFriendCode: 'FRND',
            level,
          },
        }),
      grant: mockVault.shareItemsWithContact,
    },
  ],
  [
    'sharing the contents of a folder',
    {
      send: (level) =>
        send(bulkRoute, 'POST', {
          body: {
            operation: 'share_folder_contents',
            folderId: 'folder-1',
            contactFriendCode: 'FRND',
            level,
          },
        }),
      grant: mockVault.shareFolderContentsWithContact,
    },
  ],
  [
    'sharing a folder with contacts in bulk',
    {
      send: (level) =>
        send(bulkRoute, 'POST', {
          body: {
            operation: 'share_folder_with_contacts',
            folderId: 'folder-1',
            contacts: [{ friendCode: 'FRND', level }],
          },
        }),
      grant: mockVault.shareFolderWithContacts,
    },
  ],
  [
    'sharing a category with contacts in bulk',
    {
      send: (level) =>
        send(bulkRoute, 'POST', {
          body: {
            operation: 'share_category_with_contacts',
            category: 'units',
            contacts: [{ friendCode: 'FRND', level }],
          },
        }),
      grant: mockVault.shareCategoryWithContact,
    },
  ],
  [
    'changing the level of a contact',
    {
      send: (newLevel) =>
        send(bulkRoute, 'POST', {
          body: {
            operation: 'update_contact_level',
            contactFriendCode: 'FRND',
            newLevel,
          },
        }),
      grant: mockVault.updateContactPermissionLevel,
    },
  ],
  [
    'making a share link',
    {
      send: (level) =>
        send(shareLinkRoute, 'POST', { body: { scopeType: 'all', level } }),
      grant: mockShareLinks.create,
    },
  ],
];

const NOT_A_LEVEL = [
  'owner',
  'READ',
  'read ',
  '',
  null,
  undefined,
  1,
  ['read'],
];

describe.each(levelDoors)('%s', (_name, door) => {
  it.each(['read', 'write', 'admin'])('accepts the level %s', async (level) => {
    expect((await door.send(level)).status).toBeLessThan(300);
    expect(door.grant).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(door.grant.mock.calls[0])).toContain(`"${level}"`);
  });

  it.each(NOT_A_LEVEL)('refuses the level %p', async (level) => {
    expect((await door.send(level)).status).toBe(400);
    expect(door.grant).not.toHaveBeenCalled();
  });
});

it('sharing a folder with several contacts skips only those with a wrong level', async () => {
  const { status, body } = await send(folderShareRoute, 'POST', {
    query: { id: 'folder-1' },
    body: {
      contacts: [
        { friendCode: 'GOOD', level: 'write' },
        { friendCode: 'BAD', level: 'owner' },
      ],
    },
  });

  expect(status).toBe(200);
  expect(body).toEqual({ success: true, shared: 1, failed: 1 });
  expect(mockVault.shareFolderWithContact.mock.calls).toEqual([
    ['folder-1', 'GOOD', 'write'],
  ]);
});

const categoryDoors: [string, ILevelDoor][] = [
  [
    'sharing a category in bulk',
    {
      send: (category) =>
        send(bulkRoute, 'POST', {
          body: {
            operation: 'share_category_with_contacts',
            category,
            contacts: [{ friendCode: 'FRND', level: 'read' }],
          },
        }),
      grant: mockVault.shareCategoryWithContact,
    },
  ],
  [
    'making a share link for a category',
    {
      send: (scopeCategory) =>
        send(shareLinkRoute, 'POST', {
          body: { scopeType: 'category', scopeCategory, level: 'read' },
        }),
      grant: mockShareLinks.create,
    },
  ],
];

describe.each(categoryDoors)('%s', (_name, door) => {
  it.each(['units', 'pilots', 'forces', 'encounters'])(
    'accepts %s',
    async (category) => {
      expect((await door.send(category)).status).toBeLessThan(300);
      expect(door.grant).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(door.grant.mock.calls[0])).toContain(
        `"${category}"`,
      );
    },
  );

  it.each(['unit', 'Units', 'folders', '', null, undefined, ['units']])(
    'refuses %p',
    async (category) => {
      expect((await door.send(category)).status).toBe(400);
      expect(door.grant).not.toHaveBeenCalled();
    },
  );
});

describe('the item a grant names', () => {
  const grantFor = (scopeId: string | null) => ({
    id: 'grant-1',
    granteeId: 'FRND',
    scopeType: 'item',
    scopeId,
    scopeCategory: null,
    level: 'read',
    expiresAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  });

  /** Both routes that read the item: the list, and the end of a share. */
  async function listedAndRevoked(scopeId: string | null, id: string) {
    mockPermissions.getGrantsForGrantee.mockResolvedValue([]);
    mockPermissions.getAllGrants.mockResolvedValue([grantFor(scopeId)]);
    mockPermissions.revoke.mockResolvedValue({ success: true });
    const list = await send(sharedRoute, 'GET', {});
    const revoke = await send(sharedItemRoute, 'DELETE', {
      query: { scope: 'mine', id },
    });
    return { listed: list.body.mySharedItems, revoke: revoke.status };
  }

  it.each([
    ['unit:u-1', 'unit', 'u-1'],
    ['pilot:p-1', 'pilot', 'p-1'],
    ['force:f-1', 'force', 'f-1'],
    ['encounter:e-1', 'encounter', 'e-1'],
    ['unit:family:id', 'unit', 'family:id'],
  ])('reads %s', async (scopeId, type, id) => {
    const { listed, revoke } = await listedAndRevoked(scopeId, id);
    expect(listed).toMatchObject([{ type, id }]);
    expect(revoke).toBe(200);
    expect(mockPermissions.revoke).toHaveBeenCalledWith('grant-1');
  });

  it.each([
    [null, 'u-1'],
    ['', 'u-1'],
    ['u-1', 'u-1'],
    [':u-1', 'u-1'],
    ['unit:', 'unit'],
    ['Unit:u-1', 'u-1'],
    ['folder:u-1', 'u-1'],
    [' unit:u-1', 'u-1'],
  ])('skips %p', async (scopeId, id) => {
    expect(await listedAndRevoked(scopeId, id)).toEqual({
      listed: [],
      revoke: 404,
    });
    expect(mockPermissions.revoke).not.toHaveBeenCalled();
  });
});
