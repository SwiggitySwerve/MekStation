import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ISharedItem } from '@/services/vault/sharedItems';

import { SharedItemCard } from '../SharedItemCard';

const show = (type: ISharedItem['type']) =>
  render(
    <SharedItemCard
      item={{
        id: 'item-1',
        name: 'Shared',
        type,
        level: 'read',
        ownerId: null,
        ownerName: 'Morgan',
        sharedAt: '2026-12-01T00:00:00.000Z',
        lastSyncAt: null,
        syncStatus: 'synced',
      }}
      viewMode="received"
      isProcessing={false}
      onView={() => {}}
      onRevoke={() => {}}
    />,
  );
const button = (name: string) => screen.queryByRole('button', { name });

it('offers no View for a folder, which has no page of its own', () => {
  show('folder');
  expect(button('View item')).not.toBeInTheDocument();
  expect(button('Remove from library')).toBeInTheDocument();
});

it.each(['unit', 'pilot', 'force', 'encounter'] as const)(
  'offers View for a %s',
  (type) => {
    show(type);
    expect(button('View item')).toBeInTheDocument();
  },
);
