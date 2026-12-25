/**
 * Every customizer loading boundary shows the shared skeleton, announced as a
 * status, instead of bare "Loading ..." text (row 4.1 "loading skeletons").
 */

import { act, render, screen } from '@testing-library/react';
import React from 'react';

import { CustomizerLoadingSkeleton } from '@/components/customizer/CustomizerLoadingSkeleton';
import { CustomizerCatalogBoundary } from '@/components/customizer/shared/CustomizerCatalogBoundary';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { UnitStoreProvider } from '@/stores/UnitStoreProvider';
import * as unitRegistry from '@/stores/unitStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';

jest.mock('@/stores/unitStoreRegistry', () => {
  const actual = jest.requireActual<
    typeof import('@/stores/unitStoreRegistry')
  >('@/stores/unitStoreRegistry');
  return {
    ...actual,
    hydrateOrCreateUnit: jest.fn(actual.hydrateOrCreateUnit),
  };
});

it('holds the editor back until the equipment lists are registered', async () => {
  expect(getEquipmentRegistry().isReady()).toBe(false);
  render(
    <CustomizerCatalogBoundary>
      <div>editor</div>
    </CustomizerCatalogBoundary>,
  );
  expect(screen.getByRole('status', { name: 'Loading unit' })).toBeVisible();
  expect(screen.queryByText('editor')).toBeNull();

  await act(async () => {
    await getEquipmentRegistry().initialize();
  });
  expect(screen.getByText('editor')).toBeVisible();
  expect(screen.queryByRole('status')).toBeNull();
});

it('renders a labelled status skeleton with tab, status and form placeholders', () => {
  render(<CustomizerLoadingSkeleton label="Loading unit" />);
  const status = screen.getByRole('status', { name: 'Loading unit' });
  expect(status).toHaveAttribute('aria-busy', 'true');
  expect(status.querySelectorAll('.animate-pulse').length).toBeGreaterThan(4);
  expect(screen.queryByText(/Loading unit\.\.\./)).toBeNull();
});

it('shows the skeleton while the mech unit store is not ready', () => {
  jest.mocked(unitRegistry.hydrateOrCreateUnit).mockImplementationOnce(() => {
    throw new Error('store unavailable');
  });
  render(
    <UnitStoreProvider
      activeTab={{
        id: 'pending-unit',
        name: 'Pending',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }}
    >
      <div>editor</div>
    </UnitStoreProvider>,
  );
  expect(screen.getByRole('status', { name: 'Loading unit' })).toBeVisible();
  expect(screen.queryByText('Loading unit...')).toBeNull();
  expect(screen.queryByText('editor')).toBeNull();
});
