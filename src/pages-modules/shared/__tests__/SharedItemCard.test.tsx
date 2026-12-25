import { render, screen } from '@testing-library/react';

import type { ISharedItem } from '@/services/vault/sharedItems';

import { SharedItemCard } from '../SharedItemCard';

function renderCard(
  type: ISharedItem['type'],
  level: ISharedItem['level'] = 'read',
): void {
  const item: ISharedItem = {
    id: 'item-1',
    type,
    name: 'Shared Thing',
    ownerId: 'owner-1',
    ownerName: 'Test Owner',
    level,
    sharedAt: '2026-12-01T00:00:00.000Z',
    lastSyncAt: '2026-12-02T00:00:00.000Z',
    syncStatus: 'synced',
  };
  render(
    <SharedItemCard
      item={item}
      viewMode="received"
      isProcessing={false}
      onRevoke={jest.fn()}
    />,
  );
}

it('offers View on a shared unit', () => {
  renderCard('unit');
  expect(screen.getByRole('button', { name: 'View item' })).toBeEnabled();
});

it('offers no View on a shared folder, which has no page', () => {
  renderCard('folder');
  expect(screen.queryByRole('button', { name: 'View item' })).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Remove from library' }),
  ).toBeEnabled();
});

it.each(['read', 'write', 'admin'] as const)(
  'names no right for an item stored as %s, which nothing checks',
  (level) => {
    renderCard('unit', level);
    expect(screen.getByText('Test Owner')).toBeInTheDocument();
    expect(screen.queryByText('Permission')).not.toBeInTheDocument();
    expect(screen.queryByText(/^(read|write|admin)$/i)).not.toBeInTheDocument();
  },
);
