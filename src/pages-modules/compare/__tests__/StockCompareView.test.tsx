/**
 * @spec openspec/specs/unit-comparison/spec.md
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { StockCompareView } from '@/pages-modules/compare/StockCompareView';

const atlasEntry = {
  id: 'Atlas AS7-D',
  name: 'Atlas AS7-D',
  chassis: 'Atlas',
  variant: 'AS7-D',
  tonnage: 100,
  techBase: 'INNER_SPHERE',
};

beforeEach(() => {
  global.fetch = jest.fn((url: string) =>
    Promise.resolve({
      json: () =>
        Promise.resolve(
          url === '/api/catalog'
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
  it('still searches the catalog and adds a stock unit', async () => {
    render(<StockCompareView />);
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
  });
});
