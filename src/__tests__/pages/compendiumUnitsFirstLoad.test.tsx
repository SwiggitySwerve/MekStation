/**
 * Compendium → Units first-load UX.
 * @spec openspec/specs/compendium-browser/spec.md (Unit Browser Filtering)
 *
 * While /api/catalog is in flight the page keeps its shell (title,
 * breadcrumb, family picker, search and filters) usable and shows one
 * accessible loading status in place of the results: no counts, rows,
 * pagination or empty state. Typed filters survive completion, and a late
 * response for a previous family never replaces the current family's rows.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';

import ListPage from '@/pages/compendium/units';
import { Era } from '@/types/enums/Era';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

const mockRouter = {
  query: {} as Record<string, string>,
  isReady: true,
  push: jest.fn(),
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

const atlas = {
  id: 'atlas-as7-d',
  name: 'Atlas AS7-D',
  chassis: 'Atlas',
  variant: 'AS7-D',
  tonnage: 100,
  techBase: TechBase.INNER_SPHERE,
  era: Era.STAR_LEAGUE,
  weightClass: WeightClass.ASSAULT,
  unitType: UnitType.BATTLEMECH,
  filePath: 'atlas.json',
};
const locust = {
  ...atlas,
  id: 'locust-lct-1v',
  name: 'Locust LCT-1V',
  chassis: 'Locust',
  variant: 'LCT-1V',
  tonnage: 20,
  weightClass: WeightClass.LIGHT,
  filePath: 'locust.json',
};
const sparrowhawk = {
  ...atlas,
  id: 'sparrowhawk-spr-h5',
  name: 'Sparrowhawk SPR-H5',
  chassis: 'Sparrowhawk',
  variant: 'SPR-H5',
  tonnage: 30,
  family: 'aerospace' as const,
  unitType: UnitType.AEROSPACE,
  weightClass: WeightClass.LIGHT,
  filePath: 'sparrowhawk.json',
};

interface IDeferredResponse {
  readonly url: string;
  resolve: (data: unknown[]) => Promise<void>;
}

/** fetch mock whose responses resolve only when the test says so, ignoring abort. */
function installDeferredFetch(): IDeferredResponse[] {
  const pending: IDeferredResponse[] = [];
  global.fetch = jest.fn((url: string) => {
    let settle: (value: unknown) => void = () => {};
    const promise = new Promise((resolve) => {
      settle = resolve;
    });
    pending.push({
      url,
      resolve: async (data) => {
        await act(async () => {
          settle({ json: async () => ({ success: true, data }) });
          await promise;
        });
      },
    });
    return promise;
  }) as unknown as typeof fetch;
  return pending;
}

function loadingStatus(): HTMLElement {
  return screen.getByRole('status', { name: /loading unit database/i });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRouter.query = {};
});
afterEach(cleanup);

it('keeps the page shell usable with one loading status while the catalog loads', async () => {
  const pending = installDeferredFetch();
  render(<ListPage />);

  expect(pending.map((request) => request.url)).toEqual(['/api/catalog']);
  expect(
    screen.getByRole('heading', { name: 'Unit Database' }),
  ).toBeInTheDocument();
  const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
  expect(within(breadcrumb).getByText('Units')).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Unit Family' })).toHaveValue(
    'battlemechs',
  );
  expect(
    screen.getByRole('combobox', { name: 'Filter by weight class' }),
  ).toBeEnabled();

  expect(screen.getAllByRole('status')).toHaveLength(1);
  expect(loadingStatus()).toBeVisible();
  expect(screen.queryByText(/Showing \d+ of \d+ results/)).toBeNull();
  expect(screen.queryByText(/filtered from/)).toBeNull();
  expect(screen.queryByText(/Browse 0 /)).toBeNull();
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByText(/No units are available/)).toBeNull();
  expect(screen.queryByRole('button', { name: /next|previous/i })).toBeNull();

  const search = screen.getByRole('textbox', { name: 'Search units' });
  fireEvent.change(search, { target: { value: 'loc' } });
  expect(search).toHaveValue('loc');

  await pending[0].resolve([atlas, locust]);

  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Search units' })).toHaveValue(
    'loc',
  );
  const table = screen.getByRole('table');
  expect(within(table).getByRole('link', { name: 'Locust' })).toBeVisible();
  expect(within(table).queryByRole('link', { name: 'Atlas' })).toBeNull();
  expect(screen.getByText(/Showing 1 of 1 results/)).toBeVisible();
  expect(screen.getByText(/filtered from 2 total/)).toBeVisible();
  expect(
    screen.getByText('Browse 2 canonical units from all eras'),
  ).toBeVisible();
});

it('hides the previous family rows and counts while the next family loads', async () => {
  const pending = installDeferredFetch();
  const { rerender } = render(<ListPage />);
  await pending[0].resolve([atlas, locust]);
  expect(screen.getByRole('link', { name: 'Atlas' })).toBeVisible();

  mockRouter.query = { family: 'aerospace' };
  rerender(<ListPage />);

  expect(pending.map((request) => request.url)).toEqual([
    '/api/catalog',
    '/api/catalog?family=aerospace',
  ]);
  expect(loadingStatus()).toBeVisible();
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByText(/Showing \d+ of \d+ results/)).toBeNull();
  expect(screen.queryByText(/Browse 2 /)).toBeNull();
  expect(screen.getByRole('combobox', { name: 'Unit Family' })).toHaveValue(
    'aerospace',
  );

  await pending[1].resolve([sparrowhawk]);
  expect(screen.getByRole('link', { name: 'Sparrowhawk' })).toBeVisible();
  expect(screen.getByText(/Showing 1 of 1 results/)).toBeVisible();
});

it('never lets an older family response replace the current family', async () => {
  const pending = installDeferredFetch();
  const { rerender } = render(<ListPage />);

  mockRouter.query = { family: 'aerospace' };
  rerender(<ListPage />);
  await pending[1].resolve([sparrowhawk]);
  await pending[0].resolve([atlas, locust]);

  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByRole('link', { name: 'Sparrowhawk' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Atlas' })).toBeNull();
  expect(
    screen.getByText('Browse 1 canonical units from all eras'),
  ).toBeVisible();
});
