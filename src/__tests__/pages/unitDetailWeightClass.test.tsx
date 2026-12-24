/**
 * The saved-unit detail page and the vehicle weight-class owner (3.2.9): a
 * saved support vehicle the owner refuses (no or unknown motion type) shows the
 * page's existing error state instead of throwing past the page.
 */

import { render, screen } from '@testing-library/react';

import CustomUnitDetailPage from '@/pages/units/[id]';

jest.mock('next/router', () => ({
  useRouter: () => ({ query: { id: 'support-fixture' }, pathname: '/' }),
}));

const baseUnit = {
  id: 'support-fixture',
  name: 'Support Fixture',
  chassis: 'Support Fixture',
  variant: 'Test',
  tonnage: 60,
  techBase: 'INNER_SPHERE',
  rulesLevel: 'STANDARD',
  era: '3025',
  unitType: 'Support Vehicle',
  currentVersion: 1,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

// The first draw of the whole page can take over a second on a busy runner,
// which is Testing Library's own limit.
const FIRST_DRAW = { timeout: 15000 };

describe('saved unit detail: vehicle weight class', () => {
  const originalFetch = global.fetch;

  function supply(parsedData: Record<string, unknown>) {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ...baseUnit, parsedData }),
    });
  }

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('shows a support vehicle with a known motion type and its class', async () => {
    supply({ motionType: 'Hover' });
    render(<CustomUnitDetailPage />);

    await screen.findByText('Unit Information', {}, FIRST_DRAW);
    expect(screen.getAllByText('Large Support Vehicle').length).toBeGreaterThan(
      0,
    );
  });

  it.each([[{}], [{ motionType: '' }], [{ motionType: 'Unknown' }]])(
    'shows the error state for a support vehicle with motion data %j',
    async (parsedData) => {
      supply(parsedData);
      render(<CustomUnitDetailPage />);

      expect(
        await screen.findByText('Unit Not Found', {}, FIRST_DRAW),
      ).toBeInTheDocument();
      expect(screen.getByText('Failed to load unit')).toBeInTheDocument();
      expect(screen.queryByText('Unit Information')).not.toBeInTheDocument();
    },
  );
});
