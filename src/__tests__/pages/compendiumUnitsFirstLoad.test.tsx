/**
 * Compendium → Units first-load UX.
 *
 * While /api/catalog is in flight the page keeps its shell (title,
 * breadcrumb, family picker, search and filters) usable and shows one
 * accessible loading status in place of the results: no counts, rows,
 * pagination or empty state. Typed filters survive completion, and a late
 * response for a previous family never replaces the current family's rows.
 *
 * Rows arrive first without Battle Value, which shows as pending until the
 * full catalog arrives. A pending or missing value matches no Battle Value
 * filter and sorts last in both directions.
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
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

const mockRouter = {
  pathname: '/compendium/units',
  query: {} as Record<string, string>,
  isReady: true,
  push: jest.fn(),
  /** The address the browser keeps for this page. */
  replace: jest.fn((to: { query: Record<string, string> }) => {
    mockRouter.query = to.query;
  }),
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
  fail: () => Promise<void>;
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
          settle({ ok: true, json: async () => ({ success: true, data }) });
          await promise;
        });
      },
      fail: async () => {
        await act(async () => {
          settle({
            ok: false,
            status: 500,
            json: async () => ({ success: false, error: 'Catalog down' }),
          });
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

  expect(pending.map((request) => request.url)).toEqual([
    '/api/catalog?includeBV=false',
    '/api/catalog',
  ]);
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
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByText(/No units are available/)).toBeNull();
  expect(screen.queryByRole('button', { name: /next|previous/i })).toBeNull();

  const search = screen.getByRole('textbox', { name: 'Search units' });
  fireEvent.change(search, { target: { value: 'loc' } });
  expect(search).toHaveValue('loc');

  await pending[0].resolve([atlas, locust]);

  expect(
    screen.queryByRole('status', { name: /loading unit database/i }),
  ).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Battle Value is still loading.',
  );
  expect(screen.getByRole('textbox', { name: 'Search units' })).toHaveValue(
    'loc',
  );
  const table = screen.getByRole('table');
  expect(within(table).getByRole('link', { name: 'Locust' })).toBeVisible();
  expect(within(table).queryByRole('link', { name: 'Atlas' })).toBeNull();
  expect(screen.getByText(/Showing 1 of 1 results/)).toBeVisible();
  expect(screen.getByText(/filtered from 2 total/)).toBeVisible();
});

it('hides the previous family rows and counts while the next family loads', async () => {
  const pending = installDeferredFetch();
  const { rerender } = render(<ListPage />);
  await pending[0].resolve([atlas, locust]);
  expect(screen.getByRole('link', { name: 'Atlas' })).toBeVisible();

  mockRouter.query = { family: 'aerospace' };
  rerender(<ListPage />);

  expect(pending.map((request) => request.url)).toEqual([
    '/api/catalog?includeBV=false',
    '/api/catalog',
    '/api/catalog?family=aerospace&includeBV=false',
    '/api/catalog?family=aerospace',
  ]);
  expect(loadingStatus()).toBeVisible();
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByText(/Showing \d+ of \d+ results/)).toBeNull();
  expect(screen.queryByText(/filtered from/)).toBeNull();
  expect(screen.getByRole('combobox', { name: 'Unit Family' })).toHaveValue(
    'aerospace',
  );

  await pending[2].resolve([sparrowhawk]);
  expect(screen.getByRole('link', { name: 'Sparrowhawk' })).toBeVisible();
  expect(screen.getByText(/Showing 1 of 1 results/)).toBeVisible();
});

it('never lets an older family response replace the current family', async () => {
  const pending = installDeferredFetch();
  const { rerender } = render(<ListPage />);

  mockRouter.query = { family: 'aerospace' };
  rerender(<ListPage />);
  await pending[3].resolve([sparrowhawk]);
  await pending[1].resolve([atlas, locust]);
  await pending[0].resolve([atlas, locust]);

  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByRole('link', { name: 'Sparrowhawk' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Atlas' })).toBeNull();
  expect(screen.getByText(/Showing 1 of 1 results/)).toBeVisible();
});

/** Unit names in table order. */
function rowNames(): (string | null)[] {
  return within(screen.getByRole('table'))
    .queryAllByRole('link')
    .map((link) => link.textContent);
}

it('shows matches with a pending Battle Value and never filters it as zero', async () => {
  const pending = installDeferredFetch();
  render(<ListPage />);
  await pending[0].resolve([atlas, locust]);

  expect(rowNames()).toEqual(['Atlas', 'Locust']);
  expect(screen.getAllByRole('cell', { name: 'Pending' })).toHaveLength(2);

  fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Maximum BV' }), {
    target: { value: '1000' },
  });
  expect(rowNames()).toEqual([]);
  expect(screen.getByText(/Battle Value is still loading/)).toBeVisible();

  await pending[1].resolve([
    { ...atlas, bv: 1897 },
    { ...locust, bv: 432 },
  ]);
  expect(rowNames()).toEqual(['Locust']);
  expect(screen.queryByText(/Battle Value is still loading/)).toBeNull();
  expect(screen.queryByRole('cell', { name: 'Pending' })).toBeNull();
});

it('keeps the matches and says so when Battle Value cannot be loaded', async () => {
  const pending = installDeferredFetch();
  render(<ListPage />);
  await pending[0].resolve([atlas, locust]);
  await pending[1].fail();

  expect(rowNames()).toEqual(['Atlas', 'Locust']);
  expect(screen.getByText(/Battle Value could not be loaded/)).toBeVisible();
  expect(screen.queryByRole('cell', { name: 'Pending' })).toBeNull();
});

it('sorts a unit without a Battle Value last in both directions', async () => {
  const pending = installDeferredFetch();
  render(<ListPage />);
  await pending[1].resolve([
    atlas,
    { ...locust, bv: 432 },
    { ...sparrowhawk, bv: 900 },
  ]);
  const header = within(
    screen.getByRole('columnheader', { name: /^BV/ }),
  ).getByText('BV');

  fireEvent.click(header);
  expect(rowNames()).toEqual(['Locust', 'Sparrowhawk', 'Atlas']);
  fireEvent.click(header);
  expect(rowNames()).toEqual(['Sparrowhawk', 'Locust', 'Atlas']);
});

it('asks for the catalog again on Try Again', async () => {
  const pending = installDeferredFetch();
  render(<ListPage />);
  await pending[0].fail();
  await pending[1].fail();
  fireEvent.click(await screen.findByRole('button', { name: 'Try Again' }));
  expect(loadingStatus()).toBeInTheDocument();
  await pending[3].resolve([atlas]);
  expect(screen.getAllByText(/Atlas/).length).toBeGreaterThan(0);
});

it('keeps the search and filters when you go back to the list', async () => {
  mockRouter.query = { family: 'aerospace' };
  const pending = installDeferredFetch();
  render(<ListPage />);
  const search = () => screen.getByRole('textbox', { name: 'Search units' });
  const weight = () =>
    screen.getByRole('combobox', { name: 'Filter by weight class' });
  fireEvent.change(search(), { target: { value: 'spar' } });
  fireEvent.change(weight(), { target: { value: WeightClass.LIGHT } });
  expect(mockRouter.query).toEqual({
    family: 'aerospace',
    search: 'spar',
    weightClass: WeightClass.LIGHT,
  });
  expect(pending).toHaveLength(2);

  // Opening a unit removes the page; going back draws it at its address.
  cleanup();
  render(<ListPage />);
  expect(search()).toHaveValue('spar');
  expect(weight()).toHaveValue(WeightClass.LIGHT);

  fireEvent.change(search(), { target: { value: '' } });
  fireEvent.change(weight(), { target: { value: '' } });
  expect(mockRouter.query).toEqual({ family: 'aerospace' });
});

it('reads the search from the address once the router knows it', () => {
  installDeferredFetch();
  mockRouter.isReady = false;
  const { rerender } = render(<ListPage />);
  mockRouter.isReady = true;
  mockRouter.query = { search: 'loc' };
  rerender(<ListPage />);
  expect(screen.getByRole('textbox', { name: 'Search units' })).toHaveValue(
    'loc',
  );
  expect(mockRouter.query).toEqual({ search: 'loc' });
});
