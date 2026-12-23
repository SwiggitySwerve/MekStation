/**
 * @spec openspec/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import type { CompareFetch } from '@/pages-modules/compare/designCompareLoader';

import { DesignCompareView } from '@/pages-modules/compare/DesignCompareView';
import { TechBase } from '@/types/enums/TechBase';

jest.mock('@/services/equipment/EquipmentLookupService', () => ({
  getEquipmentLookupService: () => ({
    initialize: () => Promise.resolve(),
    getById: () => undefined,
  }),
}));

const stock = {
  id: 'Atlas AS7-D',
  chassis: 'Atlas',
  model: 'AS7-D',
  tonnage: 100,
  unitType: 'BattleMech',
  armor: { type: 'STANDARD', allocation: { HEAD: 9 } },
  equipment: [{ id: 'medium-laser', location: 'LEFT_ARM' }],
};

const library = {
  units: [
    { id: 'custom-2', chassis: 'Zeus', variant: 'ZEU-X', currentVersion: 1 },
    { id: 'custom-1', chassis: 'Atlas', variant: 'AS7-X', currentVersion: 2 },
  ],
};

function makeFetch(parsedData: Record<string, unknown>) {
  const routes: Record<string, unknown> = {
    '/api/units/custom': library,
    '/api/units/custom/custom-1': {
      id: 'custom-1',
      chassis: 'Atlas',
      variant: 'AS7-X',
      currentVersion: 2,
      parsedData,
    },
    '/api/units/custom/custom-1/versions': {
      versions: [{ version: 1 }, { version: 2 }],
    },
    '/api/units?id=Atlas%20AS7-D&family=battlemechs': {
      success: true,
      data: stock,
    },
    '/api/catalog?includeBV=false&search=none&family=battlemechs': {
      success: true,
      data: [],
    },
    '/api/catalog?includeBV=false&search=atl&family=battlemechs': {
      success: true,
      data: [
        {
          id: 'Atlas AS7-K',
          name: 'Atlas AS7-K',
          chassis: 'Atlas',
          techBase: TechBase.INNER_SPHERE,
          tonnage: 100,
          family: 'battlemechs',
        },
      ],
    },
  };
  const fetchImpl: CompareFetch = (url) =>
    routes[url] === undefined
      ? Promise.resolve({
          ok: false,
          status: 404,
          json: () => Promise.resolve({}),
        })
      : Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(routes[url]),
        });
  return fetchImpl;
}

describe('DesignCompareView', () => {
  it('compares a deep-linked design with its recorded original', async () => {
    render(
      <DesignCompareView
        design={{ id: 'custom-1' }}
        base={{ kind: 'lineage' }}
        onNavigate={jest.fn()}
        fetchImpl={makeFetch({
          ...stock,
          model: 'AS7-X',
          armor: { type: 'STANDARD', allocation: { HEAD: 7 } },
          sourceDefinition: { source: 'canonical', id: 'Atlas AS7-D' },
        })}
      />,
    );
    const result = await screen.findByTestId('design-comparison');
    expect(result).toHaveTextContent('Recorded original');
    expect(result).toHaveTextContent('Atlas AS7-D');
    expect(
      screen.getByRole('table', { name: 'Armor by location' }),
    ).toHaveTextContent('-2');
    expect(screen.getByLabelText('Saved Design')).toHaveValue('custom-1');
  });

  it('asks for a base when the design records no original', async () => {
    const onNavigate = jest.fn();
    render(
      <DesignCompareView
        design={{ id: 'custom-1' }}
        base={{ kind: 'lineage' }}
        onNavigate={onNavigate}
        fetchImpl={makeFetch({ ...stock, model: 'AS7-X' })}
      />,
    );
    expect(await screen.findByText('No Original Recorded')).toBeInTheDocument();
    expect(screen.queryByTestId('design-comparison')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stock' }));
    jest.useFakeTimers();
    fireEvent.change(screen.getByLabelText('Search Stock Units'), {
      target: { value: 'atl' },
    });
    await act(async () => {
      jest.advanceTimersByTime(250);
    });
    jest.useRealTimers();
    fireEvent.click(await screen.findByRole('button', { name: /Atlas AS7-K/ }));
    expect(onNavigate).toHaveBeenCalledWith(
      '/compare?design=custom-1&base=stock%3AAtlas%20AS7-K',
    );
  });

  it('distinguishes no stock matches from a failed base search', async () => {
    render(
      <DesignCompareView
        design={{ id: 'custom-1' }}
        base={{ kind: 'lineage' }}
        onNavigate={jest.fn()}
        fetchImpl={makeFetch(stock)}
      />,
    );
    await screen.findByText('No Original Recorded');
    fireEvent.click(screen.getByRole('button', { name: 'Stock' }));
    const search = screen.getByLabelText('Search Stock Units');
    fireEvent.change(search, { target: { value: 'none' } });
    const notice = await screen.findByText('No units found');
    expect(notice).toHaveAttribute('role', 'status');
    fireEvent.change(search, { target: { value: 'error' } });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Stock search failed',
    );
    expect(notice).not.toBeInTheDocument();
  });

  it('navigates when a saved design or version is chosen', async () => {
    const onNavigate = jest.fn();
    render(
      <DesignCompareView
        design={{ id: 'custom-1' }}
        base={{ kind: 'lineage' }}
        onNavigate={onNavigate}
        fetchImpl={makeFetch({ ...stock })}
      />,
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Saved Design')).not.toBeDisabled(),
    );
    fireEvent.change(screen.getByLabelText('Saved Design'), {
      target: { value: 'custom-2' },
    });
    expect(onNavigate).toHaveBeenLastCalledWith('/compare?design=custom-2');
    fireEvent.change(await screen.findByLabelText('Version'), {
      target: { value: '1' },
    });
    expect(onNavigate).toHaveBeenLastCalledWith(
      '/compare?design=custom-1&designVersion=1',
    );
  });

  it('explains an empty library', async () => {
    const fetchImpl: CompareFetch = () =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ units: [] }),
      });
    render(
      <DesignCompareView
        design={null}
        base={{ kind: 'lineage' }}
        onNavigate={jest.fn()}
        fetchImpl={fetchImpl}
      />,
    );
    expect(await screen.findByText(/No saved designs yet/)).toBeInTheDocument();
  });

  it('shows a missing design as an alert', async () => {
    render(
      <DesignCompareView
        design={{ id: 'gone' }}
        base={{ kind: 'lineage' }}
        onNavigate={jest.fn()}
        fetchImpl={makeFetch({})}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not Found: Saved Design',
    );
  });

  describe('unit picker disclosure', () => {
    const withOriginal = () =>
      makeFetch({
        ...stock,
        model: 'AS7-X',
        sourceDefinition: { source: 'canonical', id: 'Atlas AS7-D' },
      });
    const panel = () =>
      screen.getByTestId('design-compare-pickers') as HTMLDetailsElement;
    const summary = () => panel().querySelector('summary') as HTMLElement;

    it('collapses to Change Units once a result is ready', async () => {
      render(
        <DesignCompareView
          design={{ id: 'custom-1' }}
          base={{ kind: 'lineage' }}
          onNavigate={jest.fn()}
          fetchImpl={withOriginal()}
        />,
      );
      await screen.findByTestId('design-comparison');
      expect(panel().open).toBe(false);
      expect(summary()).toHaveTextContent(/^Change Units$/);
      fireEvent.click(summary());
      expect(panel().open).toBe(true);
    });

    it('stays open as Choose Units with nothing chosen', async () => {
      render(
        <DesignCompareView
          design={null}
          base={{ kind: 'lineage' }}
          onNavigate={jest.fn()}
          fetchImpl={withOriginal()}
        />,
      );
      expect(panel().open).toBe(true);
      expect(summary()).toHaveTextContent(/^Choose Units$/);
      await waitFor(() =>
        expect(screen.getByLabelText('Saved Design')).not.toBeDisabled(),
      );
      expect(panel().open).toBe(true);
    });

    it('stays open when no original is recorded or loading fails', async () => {
      const { unmount } = render(
        <DesignCompareView
          design={{ id: 'custom-1' }}
          base={{ kind: 'lineage' }}
          onNavigate={jest.fn()}
          fetchImpl={makeFetch({ ...stock, model: 'AS7-X' })}
        />,
      );
      await screen.findByText('No Original Recorded');
      expect(panel().open).toBe(true);
      expect(summary()).toHaveTextContent(/^Choose Units$/);
      unmount();
      render(
        <DesignCompareView
          design={{ id: 'gone' }}
          base={{ kind: 'lineage' }}
          onNavigate={jest.fn()}
          fetchImpl={withOriginal()}
        />,
      );
      await screen.findByText(/Not Found: Saved Design/);
      expect(panel().open).toBe(true);
    });

    it('returns focus to the summary when a change settles into a result', async () => {
      const fetchImpl = withOriginal();
      const onNavigate = jest.fn();
      const { rerender } = render(
        <DesignCompareView
          design={{ id: 'custom-1' }}
          base={{ kind: 'lineage' }}
          onNavigate={onNavigate}
          fetchImpl={fetchImpl}
        />,
      );
      await screen.findByTestId('design-comparison');
      fireEvent.click(summary());
      const version = await screen.findByLabelText('Version');
      version.focus();
      fireEvent.change(version, { target: { value: '2' } });
      expect(onNavigate).toHaveBeenLastCalledWith(
        '/compare?design=custom-1&designVersion=2',
      );
      rerender(
        <DesignCompareView
          design={{ id: 'custom-1', version: 2 }}
          base={{ kind: 'lineage' }}
          onNavigate={onNavigate}
          fetchImpl={fetchImpl}
        />,
      );
      expect(panel().open).toBe(true);
      await waitFor(() => expect(panel().open).toBe(false));
      expect(summary()).toHaveFocus();
    });

    it('never marks a stock base applied before one is picked', async () => {
      render(
        <DesignCompareView
          design={{ id: 'custom-1' }}
          base={{ kind: 'lineage' }}
          onNavigate={jest.fn()}
          fetchImpl={withOriginal()}
        />,
      );
      await screen.findByTestId('design-comparison');
      fireEvent.click(summary());
      const kinds = within(panel()).getByRole('group', {
        name: 'Compare With',
      });
      expect(
        within(kinds)
          .getAllByRole('button')
          .map((button) => button.textContent),
      ).toEqual(['Original', 'Stock', 'Saved']);
      fireEvent.click(within(kinds).getByRole('button', { name: 'Stock' }));
      expect(
        within(kinds).getByRole('button', { name: 'Stock' }),
      ).toHaveAttribute('aria-pressed', 'false');
      expect(
        within(kinds).getByRole('button', { name: 'Stock' }),
      ).toHaveAttribute('aria-expanded', 'true');
      expect(
        within(kinds).getByRole('button', { name: 'Original' }),
      ).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByLabelText('Search Stock Units')).toBeInTheDocument();
      expect(screen.getByTestId('design-comparison')).toHaveTextContent(
        'Recorded original',
      );
    });
  });

  describe('with a stock base chosen before any saved design', () => {
    function routeFetch(
      routes: Record<string, unknown | Promise<unknown>>,
      calls: string[] = [],
    ): CompareFetch {
      return (url) => {
        calls.push(url);
        const body = routes[url];
        if (body === undefined) {
          return Promise.resolve({
            ok: false,
            status: 404,
            json: () => Promise.resolve({ success: false }),
          });
        }
        return Promise.resolve(body).then((value) => ({
          ok: true,
          status: 200,
          json: () => Promise.resolve(value),
        }));
      };
    }

    const ontos = {
      success: true,
      data: {
        id: 'Ontos OHO-1',
        chassis: 'Ontos',
        model: 'OHO-1',
        unitType: 'Vehicle',
      },
    };

    it('shows the stock identity, then keeps it when a design is picked', async () => {
      const calls: string[] = [];
      const onNavigate = jest.fn();
      render(
        <DesignCompareView
          design={null}
          base={{ kind: 'stock', id: 'Ontos OHO-1', family: 'vehicles' }}
          onNavigate={onNavigate}
          fetchImpl={routeFetch(
            {
              '/api/units/custom': library,
              '/api/units?id=Ontos%20OHO-1&family=vehicles': ontos,
            },
            calls,
          )}
        />,
      );
      const preview = await screen.findByTestId('design-compare-stock-base');
      await waitFor(() => expect(preview).toHaveTextContent('Ontos OHO-1'));
      expect(preview).toHaveTextContent('Vehicles');
      await waitFor(() =>
        expect(screen.getByLabelText('Saved Design')).not.toBeDisabled(),
      );
      fireEvent.change(screen.getByLabelText('Saved Design'), {
        target: { value: 'custom-1' },
      });
      expect(onNavigate).toHaveBeenLastCalledWith(
        '/compare?design=custom-1&base=stock%3AOntos%20OHO-1&baseFamily=vehicles',
      );
      expect(
        screen.queryByText('Loading comparison...'),
      ).not.toBeInTheDocument();
      expect(calls.filter((url) => url.startsWith('/api/units?'))).toEqual([
        '/api/units?id=Ontos%20OHO-1&family=vehicles',
      ]);
    });

    it('never shows an earlier stock base that resolves late', async () => {
      let resolveAlpha: (value: unknown) => void = () => undefined;
      const alpha = new Promise((resolve) => {
        resolveAlpha = resolve;
      });
      const fetchImpl = routeFetch({
        '/api/units/custom': library,
        '/api/units?id=A&family=vehicles': alpha,
        '/api/units?id=B&family=vehicles': {
          success: true,
          data: {
            id: 'B',
            unitType: 'Vehicle',
            chassis: 'Bravo',
            model: 'B-1',
          },
        },
      });
      const { rerender } = render(
        <DesignCompareView
          design={null}
          base={{ kind: 'stock', id: 'A', family: 'vehicles' }}
          onNavigate={jest.fn()}
          fetchImpl={fetchImpl}
        />,
      );
      rerender(
        <DesignCompareView
          design={null}
          base={{ kind: 'stock', id: 'B', family: 'vehicles' }}
          onNavigate={jest.fn()}
          fetchImpl={fetchImpl}
        />,
      );
      const preview = await screen.findByTestId('design-compare-stock-base');
      await waitFor(() => expect(preview).toHaveTextContent('Bravo B-1'));
      await act(async () => {
        resolveAlpha({
          success: true,
          data: {
            id: 'A',
            unitType: 'Vehicle',
            chassis: 'Alpha',
            model: 'A-1',
          },
        });
        await alpha;
      });
      expect(preview).toHaveTextContent('Bravo B-1');
      expect(preview).not.toHaveTextContent('Alpha');
      // A newer base still loading never shows the previous unit's name.
      rerender(
        <DesignCompareView
          design={null}
          base={{ kind: 'stock', id: 'C', family: 'vehicles' }}
          onNavigate={jest.fn()}
          fetchImpl={fetchImpl}
        />,
      );
      const next = screen.getByTestId('design-compare-stock-base');
      expect(next).not.toHaveTextContent('Bravo');
      expect(next).toHaveTextContent('Loading stock unit...');
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Stock unit "C" is not in the catalog.',
      );
    });

    it('explains a stock base the catalog does not have', async () => {
      render(
        <DesignCompareView
          design={null}
          base={{ kind: 'stock', id: 'Gone' }}
          onNavigate={jest.fn()}
          fetchImpl={routeFetch({ '/api/units/custom': library })}
        />,
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Stock unit "Gone" is not in the catalog.',
      );
    });

    it('searches the chosen unit family and keeps it on the base', async () => {
      const calls: string[] = [];
      const onNavigate = jest.fn();
      render(
        <DesignCompareView
          design={{ id: 'custom-1' }}
          base={{ kind: 'lineage' }}
          onNavigate={onNavigate}
          fetchImpl={routeFetch(
            {
              '/api/units/custom': library,
              '/api/units/custom/custom-1': {
                id: 'custom-1',
                currentVersion: 1,
                parsedData: { chassis: 'Atlas', model: 'AS7-X' },
              },
              '/api/catalog?includeBV=false&search=spr&family=aerospace': {
                success: true,
                data: [
                  {
                    id: 'Sparrowhawk SPR-H5',
                    name: 'Sparrowhawk SPR-H5',
                    chassis: 'Sparrowhawk',
                    family: 'aerospace',
                    techBase: TechBase.INNER_SPHERE,
                    tonnage: 30,
                  },
                ],
              },
            },
            calls,
          )}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Stock' }));
      const family = screen.getByLabelText('Unit Family');
      expect(family).toHaveValue('battlemechs');
      expect(
        Array.from((family as HTMLSelectElement).options).map((o) => o.text),
      ).toEqual([
        'BattleMechs',
        'Vehicles',
        'Aerospace',
        'Capital Ships',
        'Battle Armor',
        'Infantry',
        'ProtoMechs',
      ]);
      fireEvent.change(family, { target: { value: 'aerospace' } });
      jest.useFakeTimers();
      fireEvent.change(screen.getByLabelText('Search Stock Units'), {
        target: { value: 'spr' },
      });
      await act(async () => {
        jest.advanceTimersByTime(250);
      });
      jest.useRealTimers();
      fireEvent.click(
        await screen.findByRole('button', { name: /Sparrowhawk SPR-H5/ }),
      );
      expect(calls).toContain(
        '/api/catalog?includeBV=false&search=spr&family=aerospace',
      );
      expect(onNavigate).toHaveBeenLastCalledWith(
        '/compare?design=custom-1&base=stock%3ASparrowhawk%20SPR-H5&baseFamily=aerospace',
      );
    });

    it('starts the family search on the current stock base family', async () => {
      render(
        <DesignCompareView
          design={{ id: 'custom-1' }}
          base={{ kind: 'stock', id: 'Ontos OHO-1', family: 'vehicles' }}
          onNavigate={jest.fn()}
          fetchImpl={routeFetch({ '/api/units/custom': library })}
        />,
      );
      expect(screen.getByLabelText('Unit Family')).toHaveValue('vehicles');
      // Let the library and comparison loads settle inside the test.
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Not Found: Saved Design',
      );
      await waitFor(() =>
        expect(screen.getByLabelText('Saved Design')).not.toBeDisabled(),
      );
    });
  });
});
