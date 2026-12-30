/**
 * The connection points load when the first body is drawn. Here they cannot be
 * loaded at first. The tests run in order: the points load once per page.
 * @spec docs/miniature-weapon-mounts.md
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import { logger } from '@/utils/logger';

import { loadBattleParts } from '../../battleMiniatures/loadBattleParts';
import { resolveBody } from '../../battleMiniatures/resolveBody';
import { partsFromSurfaces } from '../../miniatureAssets/decode';
import {
  loadAssetSurfaces,
  loadModel,
  loadWeapon,
} from '../../miniatureAssets/load';
import { workshopItems, workshopRoster } from '../../miniatureWorkshop/catalog';
import { ModelComparison } from '../../miniatureWorkshop/ModelComparison';
import {
  bodySurfaces,
  drawnWeapons,
  MAD_3R,
  weaponSurfaces,
} from './weaponFiles.test-support';

let mockOffline = true;
const mockAsked = jest.fn();
jest.mock('../fitBody', () => {
  mockAsked();
  if (mockOffline) throw Error('offline');
  return jest.requireActual('../fitBody');
});
jest.mock('../../battleMiniatures/resolveBody', () => ({
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
jest.mock('../../miniatureAssets/load', () => ({
  ...jest.requireActual('../../miniatureAssets/load'),
  loadAssetSurfaces: jest.fn(),
  loadModel: jest.fn(),
  loadWeapon: jest.fn(),
}));
jest.mock('../../tabletop/miniatureRendering/miniatureImage', () =>
  jest
    .requireActual(
      '../../miniatureWorkshop/__tests__/miniatureImageMock.test-support',
    )
    .miniatureImageMock(),
);

const design = 'marauder-mad-3r';
const item = workshopItems(workshopEntries()).find((i) =>
  i.variantIds?.includes(design),
)!;
const workshop = () =>
  render(
    <ModelComparison
      item={item}
      variantId={design}
      loadStock={async () => MAD_3R}
    />,
  );
const body = '[data-miniature-asset="marauder-original"]';

let warn: jest.SpyInstance;
beforeEach(() => {
  mockAsked.mockClear();
  warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  jest.mocked(loadAssetSurfaces).mockResolvedValue(bodySurfaces());
  jest
    .mocked(loadModel)
    .mockImplementation(async (asset) =>
      partsFromSurfaces(asset.id, bodySurfaces()),
    );
  jest
    .mocked(loadWeapon)
    .mockImplementation(async ({ id }) => weaponSurfaces(id));
});
afterEach(() => warn.mockRestore());

it('shows the bare body in battle, with a warning', async () => {
  jest.mocked(resolveBody).mockResolvedValue({
    id: design,
    recipe: workshopRoster.find((r) => r.referenceId === design)!,
    tonnage: 75,
  });
  const unavailable = jest.fn();
  const weapons = [{ id: '1', name: 'PPC', location: 'LA' }] as never;
  const parts = await loadBattleParts(
    { reference: design, tonnage: 75, weapons },
    new AbortController().signal,
    unavailable,
  );
  expect(parts![0].assetId).toBe('marauder-original');
  expect(drawnWeapons(parts)).toBe(0);
  expect(unavailable).toHaveBeenCalled();
  expect(warn).toHaveBeenCalled();
});

it('shows the bare body in the Workshop, and asks again for each new view', async () => {
  const { container, unmount } = workshop();
  await screen.findByRole('alert');
  await waitFor(() => expect(container.querySelector(body)).toBeTruthy());
  expect(mockAsked).toHaveBeenCalledTimes(1);
  unmount();
  workshop();
  await waitFor(() => expect(mockAsked).toHaveBeenCalledTimes(2));
  await screen.findByRole('alert');
  // It does not keep asking on its own.
  expect(mockAsked).toHaveBeenCalledTimes(2);
});

it('draws the weapons once a retry finds the points', async () => {
  workshop();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Weapon models unavailable. The body is shown without them.',
  );
  expect(loadWeapon).not.toHaveBeenCalled();
  mockOffline = false;
  fireEvent.click(screen.getByRole('button', { name: 'Retry Weapons' }));
  await screen.findByRole('group', { name: 'Weapon Shapes' });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(loadWeapon).toHaveBeenCalled();
});
