/**
 * A page opened while the server cannot be reached says so, and shows its
 * content by itself once there is a connection again.
 */
import { act, cleanup, render, screen } from '@testing-library/react';

import UnitListPage from '@/pages/compendium/units';
import UnitPage from '@/pages/compendium/units/[id]';
import GamesPage from '@/pages/gameplay/games';
import SavedUnitPage from '@/pages/units/[id]';
import { ASK_AGAIN_AFTER_MS } from '@/utils/loadJson';

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: 'atlas-as7-d' },
    pathname: '/',
    isReady: true,
    push: jest.fn(),
  }),
}));

const atlas = {
  id: 'atlas-as7-d',
  name: 'Atlas AS7-D',
  chassis: 'Atlas',
  model: 'AS7-D',
  variant: 'AS7-D',
  tonnage: 100,
  techBase: 'INNER_SPHERE',
  rulesLevel: 'STANDARD',
  era: 'Star League',
  weightClass: 'Assault',
  unitType: 'BattleMech',
  currentVersion: 1,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  parsedData: {},
};

const originalFetch = global.fetch;
let connection: 'cut' | 'cut midway' | 'up';

/** Every request gets `body` while the connection is up. */
function serve(body: unknown): void {
  global.fetch = jest.fn(async () => {
    if (connection === 'cut') throw new TypeError('Failed to fetch');
    return {
      ok: true,
      status: 200,
      json: async () => {
        if (connection !== 'up') throw new TypeError('network error');
        return body;
      },
    };
  }) as unknown as typeof fetch;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  cleanup();
  jest.useRealTimers();
  global.fetch = originalFetch;
});

const PAGES = [
  ['the unit list', UnitListPage, { data: [atlas] }, 'Atlas'],
  ['a unit', UnitPage, { success: true, data: atlas }, 'Atlas AS7-D'],
  ['a saved unit', SavedUnitPage, atlas, 'Atlas AS7-D'],
  ['the games list', GamesPage, { matches: [] }, 'No Finished Games Yet'],
] as const;

describe.each(PAGES)('%s', (_name, Page, body, content) => {
  it.each(['cut', 'cut midway'] as const)(
    'recovers when the connection was %s',
    async (how) => {
      connection = how;
      serve(body);
      render(<Page />);

      expect(
        await screen.findByText(/Check that MekStation is running/, undefined, {
          timeout: 15000,
        }),
      ).toHaveTextContent('Trying again…');
      expect(screen.queryByText(/Not Found/)).toBeNull();

      connection = 'up';
      expect(
        (await screen.findAllByText(content, undefined, { timeout: 15000 }))[0],
      ).toBeVisible();
      expect(screen.queryByText(/Trying again/)).toBeNull();
    },
  );

  it('stops asking when it is left', async () => {
    connection = 'cut';
    serve(body);
    const { unmount } = render(<Page />);
    await act(() => jest.advanceTimersByTimeAsync(3 * ASK_AGAIN_AFTER_MS));
    const asked = jest.mocked(global.fetch).mock.calls.length;
    expect(asked).toBeGreaterThan(3);

    unmount();
    await jest.advanceTimersByTimeAsync(3 * ASK_AGAIN_AFTER_MS);
    expect(global.fetch).toHaveBeenCalledTimes(asked);
  });
});
