/** @spec openspec/changes/complete-designer-journey/specs/unit-services/spec.md */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import StockDetail from '@/pages/compendium/units/[id]';
import SavedDetail from '@/pages/units/[id]';

const mockRouter = { query: {} as Record<string, string>, push: jest.fn() };
const mockIndex = jest.fn();
const mockLoad = jest.fn();
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getIndex: mockIndex }),
}));
jest.mock(
  '@/components/customizer/tabs/useMultiUnitTabsController.helpers',
  () => ({
    loadUnitIntoTab: mockLoad,
  }),
);

const originalFetch = global.fetch;
const mech = {
  id: 'tomahawk-c',
  chassis: 'Tomahawk',
  variant: 'C',
  tonnage: 100,
  name: 'Tomahawk C',
  unitType: 'BattleMech',
  techBase: 'CLAN',
  era: 'CLAN_INVASION',
  rulesLevel: 'STANDARD',
  weightClass: 'ASSAULT',
};
const fighter = {
  ...mech,
  unitType: 'Aerospace',
  family: 'aerospace',
  tonnage: 60,
};
const saved = {
  ...mech,
  id: 'custom-123',
  currentVersion: 2,
  parsedData: {},
  createdAt: '2026-12-19T12:00:00Z',
  updatedAt: '2026-12-19T12:00:00Z',
};
const response = (data: unknown) => ({
  ok: true,
  status: 200,
  json: async () => data,
});

afterEach(() => {
  global.fetch = originalFetch;
  jest.clearAllMocks();
});

it('opens the selected fighter, preserving the family on both actions even with a namesake Mech', async () => {
  mockRouter.query = { id: fighter.id, family: 'aerospace' };
  global.fetch = jest
    .fn()
    .mockResolvedValue(response({ success: true, data: fighter }));
  mockIndex.mockResolvedValue([mech, fighter]);
  render(<StockDetail />);
  const customize = await screen.findByRole('button', { name: 'Customize' });
  expect(
    screen.getByRole('link', { name: 'Compare with saved design' }),
  ).toHaveAttribute(
    'href',
    '/compare?mode=design&base=stock%3Atomahawk-c&baseFamily=aerospace',
  );
  fireEvent.click(customize);
  await waitFor(() =>
    expect(mockLoad).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'canonical',
        unit: fighter,
      }),
    ),
  );
  expect(mockIndex).toHaveBeenCalledWith(
    expect.objectContaining({ family: 'aerospace' }),
  );
  mockLoad.mock.calls[0][0].navigateToTab('fighter-tab');
  expect(mockRouter.push).toHaveBeenCalledWith(
    '/customizer/fighter-tab/overview',
  );
});

it('refuses to open a namesake from the wrong family when the exact entry disappears', async () => {
  mockRouter.query = { id: fighter.id, family: 'aerospace' };
  global.fetch = jest
    .fn()
    .mockResolvedValue(response({ success: true, data: fighter }));
  mockIndex.mockResolvedValue([mech]);
  render(<StockDetail />);
  fireEvent.click(await screen.findByRole('button', { name: 'Customize' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/catalog/i);
  expect(mockLoad).not.toHaveBeenCalled();
});

it('offers only read-only viewing for a stock capital ship', async () => {
  mockRouter.query = { id: 'union', family: 'capital' };
  global.fetch = jest.fn().mockResolvedValue(
    response({
      success: true,
      data: {
        ...mech,
        id: 'union',
        unitType: 'DropShip',
        name: 'Union',
      },
    }),
  );
  render(<StockDetail />);
  expect(
    await screen.findByRole('button', { name: 'Open read-only' }),
  ).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Customize' })).toBeNull();
});

it('checks the displayed saved design and pins comparison to its displayed version', async () => {
  mockRouter.query = { id: saved.id };
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce(response(saved))
    .mockResolvedValueOnce(
      response({
        designId: saved.id,
        name: saved.name,
        unitType: saved.unitType,
        currentVersion: 2,
        combat: { eligible: true, message: 'Combat is ready.' },
        solo: { eligible: true, message: 'Solo is ready.' },
      }),
    );
  render(<SavedDetail />);
  await screen.findByText('Unit Information');
  expect(screen.getByRole('link', { name: 'Compare design' })).toHaveAttribute(
    'href',
    '/compare?design=custom-123&designVersion=2',
  );
  expect(screen.getByRole('button', { name: 'Download MTF' })).toBeEnabled();
  expect(await screen.findByText('Solo is ready.')).toBeVisible();
  expect(screen.getByText(/Saved version 2/)).toHaveTextContent(
    'Unsaved edits excluded',
  );
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/units/custom/custom-123/eligibility',
    expect.objectContaining({ cache: 'no-store' }),
  );
});

it('never exposes an edit or download for a delayed response to a previous route', async () => {
  mockRouter.query = { id: 'custom-old' };
  let release!: (r: ReturnType<typeof response>) => void;
  global.fetch = jest
    .fn()
    .mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    )
    .mockResolvedValueOnce(response(saved))
    .mockResolvedValue(response({}));
  const { rerender } = render(<SavedDetail />);
  mockRouter.query = { id: saved.id };
  rerender(<SavedDetail />);
  await screen.findByText('Unit Information');
  await act(async () =>
    release(response({ ...saved, id: 'custom-old', chassis: 'Wrong' })),
  );
  expect(screen.queryAllByText('Wrong C')).toHaveLength(0);
  expect(screen.getByRole('link', { name: 'Compare design' })).toHaveAttribute(
    'href',
    '/compare?design=custom-123&designVersion=2',
  );
});
