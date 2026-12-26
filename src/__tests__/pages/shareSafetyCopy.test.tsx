/**
 * Share page copy must describe what actually happens: redeeming a link only
 * validates it and records one use, and no rendered control creates links.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { existsSync } from 'fs';
import { join } from 'path';
import React from 'react';

import type { ISharedItem } from '@/services/vault/sharedItems';
import type { IShareLink } from '@/types/vault';

import { fetchShareLinksList } from '@/pages-modules/share/pageHelpers';
import { sharedItemPath } from '@/pages-modules/shared/pageHelpers';
import ManageShareLinksPage from '@/pages/share';
import ShareLinkPage from '@/pages/share/[token]';
import SharedPage from '@/pages/shared';

const mockPush = jest.fn();

jest.mock('next/head', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('next/router', () => ({
  useRouter: () => ({
    route: '/share/[token]',
    pathname: '/share/[token]',
    query: { token: 'tok-123' },
    asPath: '/share/tok-123',
    push: mockPush,
    replace: jest.fn(),
    back: jest.fn(),
    reload: jest.fn(),
  }),
}));

jest.mock('@/pages-modules/share/pageHelpers', () => ({
  ...jest.requireActual('@/pages-modules/share/pageHelpers'),
  fetchShareLinksList: jest.fn().mockResolvedValue([]),
}));

jest.mock('@/pages-modules/shared/pageHelpers', () => ({
  ...jest.requireActual('@/pages-modules/shared/pageHelpers'),
  fetchSharedItemsList: jest
    .fn()
    .mockResolvedValue({ sharedWithMe: [], mySharedItems: [] }),
}));

const redeemedLink = {
  id: 'link-1',
  token: 'tok-123',
  scopeType: 'all',
  scopeId: null,
  scopeCategory: null,
  level: 'read',
  expiresAt: null,
  maxUses: 5,
  useCount: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  label: 'Lance roster',
  isActive: true,
};

function mockRedeemResponse(body: unknown): void {
  global.fetch = jest.fn().mockResolvedValue({
    json: async () => body,
  }) as unknown as typeof fetch;
}

describe('shared item view link', () => {
  it.each(['unit', 'pilot', 'force', 'encounter'] as const)(
    'leads to the page of a shared %s',
    (type) => {
      const path = sharedItemPath({ type, id: 'abc' } as ISharedItem);
      const page = path!.replace(/abc$/, '[id].tsx');
      expect(existsSync(join(__dirname, '../../pages', page))).toBe(true);
    },
  );
});

describe('share link redeem page', () => {
  beforeEach(() => mockPush.mockClear());

  it('reports a validated link and recorded use without claiming access or vault content', async () => {
    mockRedeemResponse({ success: true, link: redeemedLink });
    render(<ShareLinkPage />);

    expect(
      await screen.findByText(
        /validated and one use was recorded\. no content has been added to your vault/i,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/access granted/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/available in your vault/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/you now have/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /go to vault/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Lance roster')).toBeInTheDocument();
    expect(screen.getByText('1 / 5')).toBeInTheDocument();
  });

  it.each(['read', 'write', 'admin'])(
    'promises no rights for a link stored as %s, which nothing gives',
    async (level) => {
      mockRedeemResponse({ success: true, link: { ...redeemedLink, level } });
      render(<ShareLinkPage />);

      expect(await screen.findByText('Lance roster')).toBeInTheDocument();
      expect(screen.queryByText('Permission')).not.toBeInTheDocument();
      expect(
        screen.queryByText(/full access|copy & edit|view & copy/i),
      ).not.toBeInTheDocument();
    },
  );

  it('labels the home navigation truthfully and still navigates home', async () => {
    mockRedeemResponse({ success: true, link: redeemedLink });
    render(<ShareLinkPage />);

    const homeButton = await screen.findByRole('button', { name: 'Go Home' });
    fireEvent.click(homeButton);
    expect(mockPush).toHaveBeenCalledWith('/');
  });

  it('keeps the specific error for a used-up link', async () => {
    mockRedeemResponse({
      success: false,
      error: 'Share link has reached maximum uses',
      errorCode: 'MAX_USES',
    });
    render(<ShareLinkPage />);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Share Link Used Up',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Try Again' }),
    ).toBeInTheDocument();
  });
});

/** No link reaches another person, so each page names what does work. */
describe('handing a design over', () => {
  it.each([
    ['Share Links', <ManageShareLinksPage key="links" />],
    ['Shared Items', <SharedPage key="shared" />],
    ['a redeemed link', <ShareLinkPage key="redeemed" />],
  ])('is explained on %s', async (_name, page) => {
    mockRedeemResponse({ success: true, link: redeemedLink });
    render(page);

    const note = await screen.findByRole('note');
    expect(note).toHaveTextContent(/work only on this computer/);
    expect(note).toHaveTextContent(/Download MTF or Download BLK/);
    expect(note).toHaveTextContent(/Import Unit/);
    expect(screen.getByRole('link', { name: 'My Units' })).toHaveAttribute(
      'href',
      '/units',
    );
  });

  it('offers no copy of a stored link, which would open nowhere', async () => {
    jest
      .mocked(fetchShareLinksList)
      .mockResolvedValueOnce([redeemedLink as unknown as IShareLink]);
    render(<ManageShareLinksPage />);

    expect(await screen.findByText('Lance roster')).toBeInTheDocument();
    expect(screen.queryByTitle('Copy share URL')).not.toBeInTheDocument();
    expect(screen.queryByText(/tok-123/)).not.toBeInTheDocument();
    expect(screen.getByTitle('Delete link')).toBeInTheDocument();
  });

  it.each(['read', 'write', 'admin'])(
    'names no right for a link stored as %s, which nothing checks',
    async (level) => {
      jest
        .mocked(fetchShareLinksList)
        .mockResolvedValueOnce([
          { ...redeemedLink, level } as unknown as IShareLink,
        ]);
      render(<ManageShareLinksPage />);

      const row = (await screen.findByText('Lance roster')).closest('tr');
      expect(row).toHaveTextContent('All Content');
      expect(row).not.toHaveTextContent(/read|write|admin/i);
      expect(
        screen.queryByRole('columnheader', { name: 'Level' }),
      ).not.toBeInTheDocument();
    },
  );

  it('asks before deleting a link', async () => {
    jest
      .mocked(fetchShareLinksList)
      .mockResolvedValueOnce([redeemedLink as unknown as IShareLink]);
    global.fetch = jest.fn().mockResolvedValue({ ok: true });
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    render(<ManageShareLinksPage />);

    fireEvent.click(await screen.findByTitle('Delete link'));
    expect(global.fetch).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Delete Link?' });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Delete Link' }),
    );

    expect(await screen.findByText('No share links yet')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith('/api/vault/share/link-1', {
      method: 'DELETE',
    });
  });
});

describe('share empty states', () => {
  it('does not point to a nonexistent share control on My Shared Items', async () => {
    render(<SharedPage />);

    fireEvent.click(
      await screen.findByRole('tab', { name: /my shared items/i }),
    );
    expect(
      screen.getByText("You haven't shared anything yet"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/detail pages/i)).not.toBeInTheDocument();
  });
});
