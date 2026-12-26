import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { StockCompareView } from '@/pages-modules/compare/StockCompareView';
import { TechBase } from '@/types/enums/TechBase';

const atlasEntry = {
  id: 'Atlas AS7-D',
  name: 'Atlas AS7-D',
  chassis: 'Atlas',
  variant: 'AS7-D',
  tonnage: 100,
  techBase: TechBase.INNER_SPHERE,
};

beforeEach(() => {
  global.fetch = jest.fn((url: string) =>
    Promise.resolve({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve(
          url === '/api/catalog?includeBV=false'
            ? { success: true, data: [atlasEntry] }
            : {
                success: true,
                data: {
                  id: 'Atlas AS7-D',
                  name: 'Atlas AS7-D',
                  tonnage: 100,
                  techBase: 'INNER_SPHERE',
                  movement: { walk: 3, jump: 0 },
                },
              },
        ),
    }),
  ) as unknown as typeof fetch;
});

describe('StockCompareView', () => {
  it.each([
    { field: 'family', entry: { ...atlasEntry, family: 'vehicles' } },
    { field: 'techBase', entry: { ...atlasEntry, techBase: null } },
  ])('rejects an invalid $field before selection', async ({ entry }) => {
    jest.mocked(global.fetch).mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: [entry] }),
    } as Response);
    render(<StockCompareView />);
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'atl' },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load units',
    );
    expect(
      screen.queryByRole('button', { name: /Add Atlas/ }),
    ).not.toBeInTheDocument();
  });

  it('distinguishes a pending or failed catalog request from no matches', async () => {
    jest.mocked(global.fetch).mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ success: false }),
    } as Response);
    render(<StockCompareView />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'atl' } });
    expect(screen.getByRole('status')).toHaveTextContent('Loading units');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load units',
    );
    expect(screen.queryByText(/No units found/)).not.toBeInTheDocument();
  });

  it('announces an empty search once without repeating a long query', async () => {
    const term = 'NoSuchUnit'.repeat(6);
    render(<StockCompareView />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: term } });
    const notice = await screen.findByText(/^No units found/);
    expect(notice).toHaveAttribute('role', 'status');
    expect(notice).not.toHaveTextContent(term);
    expect(screen.queryByText('No Units Selected')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    expect(screen.getByText('No Units Selected')).toBeInTheDocument();
  });

  it('says that a design is Mixed', async () => {
    jest.mocked(global.fetch).mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: [{ ...atlasEntry, isMixedTech: true }],
      }),
    } as Response);
    render(<StockCompareView />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'atl' } });
    expect(
      await screen.findByRole('button', { name: /Add Atlas/ }),
    ).toHaveTextContent('100t - Mixed');
  });

  it('holds four units when a fifth is picked while the fourth loads', async () => {
    const entries = [1, 2, 3, 4, 5].map((n) => ({
      ...atlasEntry,
      id: `atlas-${n}`,
      name: `Atlas ${n}`,
      variant: String(n),
    }));
    const held: Array<() => void> = [];
    let hold = false;
    global.fetch = jest.fn((url: string) => {
      const respond = () => ({
        ok: true,
        status: 200,
        json: async () =>
          url.startsWith('/api/catalog')
            ? { success: true, data: entries }
            : {
                success: true,
                data: {
                  id: decodeURIComponent(url.split('=')[1]),
                  name: 'Atlas',
                  tonnage: 100,
                  techBase: 'INNER_SPHERE',
                  movement: { walk: 3, jump: 0 },
                },
              },
      });
      if (!hold) return Promise.resolve(respond());
      return new Promise((resolve) => held.push(() => resolve(respond())));
    }) as unknown as typeof fetch;

    render(<StockCompareView />);
    const search = () => screen.getByRole('textbox');
    const add = (n: number) =>
      screen.findByRole('button', { name: `Add Atlas ${n} to comparison` });
    for (const n of [1, 2, 3]) {
      fireEvent.change(search(), { target: { value: 'atl' } });
      fireEvent.click(await add(n));
      await waitFor(() => expect(search()).toHaveValue(''));
    }

    hold = true;
    fireEvent.change(search(), { target: { value: 'atl' } });
    fireEvent.click(await add(4));
    fireEvent.click(await add(5));
    await act(async () => held.forEach((release) => release()));

    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(4);
  });

  it('still searches the catalog and adds a stock unit', async () => {
    render(<StockCompareView />);
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/catalog?includeBV=false',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Search units to compare' }),
      {
        target: { value: 'atl' },
      },
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Add Atlas AS7-D to comparison',
      }),
    );
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith('/api/units?id=Atlas%20AS7-D'),
    );
    expect(
      await screen.findByText('You can add 3 more units to compare'),
    ).toBeInTheDocument();
    // One table serves every width, so each stat is named once.
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(screen.getAllByRole('rowheader', { name: 'Tonnage' })).toHaveLength(
      1,
    );
  });

  it.each([
    {
      failure: 'a refused answer',
      answer: () =>
        Promise.resolve({
          ok: false,
          status: 404,
          json: async () => ({ success: false }),
        } as Response),
    },
    {
      failure: 'a lost connection',
      answer: () => Promise.reject(new Error('offline')),
    },
  ])('says so and keeps the search after $failure', async ({ answer }) => {
    render(<StockCompareView />);
    const search = screen.getByRole('textbox');
    fireEvent.change(search, { target: { value: 'atl' } });
    const add = await screen.findByRole('button', { name: /Add Atlas/ });
    jest.mocked(global.fetch).mockImplementationOnce(answer);
    fireEvent.click(add);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load Atlas AS7-D',
    );
    expect(search).toHaveValue('atl');

    fireEvent.click(await screen.findByRole('button', { name: /Add Atlas/ }));
    await waitFor(() => expect(search).toHaveValue(''));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
