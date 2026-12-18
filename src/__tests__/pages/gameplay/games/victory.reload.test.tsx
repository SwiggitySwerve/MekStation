/**
 * V211-02 regression: reloading `/gameplay/games/<id>/victory` after the
 * in-memory session is gone must recover the post-battle report from the
 * persisted match (`GET /api/matches/:id`, the same source the reload-safe
 * `/gameplay/matches/<id>` route reads) instead of dead-ending on
 * "No active session".
 *
 * @spec openspec/specs/game-session-management/spec.md "Session Publishes
 *   Outcome Ready Event" (completed outcome is POSTed to /api/matches)
 * @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
 */

import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import VictoryPage from '@/pages/gameplay/games/[id]/victory';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { REPLAY_FIDELITY_READER_MAX_QUERY } from '@/types/gameplay/ReplayFidelityVersion';

const mockReplace = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: jest.fn(),
    query: { id: 'match-v211' },
    pathname: '/gameplay/games/[id]/victory',
    isReady: true,
  }),
}));

function mockFetchStatus(status: number): jest.Mock {
  const fetchMock = jest.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({}),
  }));
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  return fetchMock;
}

describe('victory route reload recovery (V211-02)', () => {
  beforeEach(() => {
    mockReplace.mockReset();
    useGameplayStore.setState({ session: null });
  });

  it('redirects to the persisted match report when the session is gone', async () => {
    const fetchMock = mockFetchStatus(200);

    render(<VictoryPage />);

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/gameplay/matches/match-v211'),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/matches/match-v211?${REPLAY_FIDELITY_READER_MAX_QUERY}`,
    );
    expect(screen.queryByTestId('victory-no-session')).not.toBeInTheDocument();
  });

  it('keeps the no-session guidance when nothing was persisted', async () => {
    mockFetchStatus(404);

    render(<VictoryPage />);

    expect(await screen.findByTestId('victory-no-session')).toBeVisible();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  // Row 2.1.7: a log stamped above the requester's reader maximum answers
  // 409. The non-OK branch is unchanged since v2.1.3, so this is also
  // what a v2.1.3 tab shows: the existing `missing` guidance, no redirect.
  it('falls back to the no-session guidance on a 409 reload-required answer', async () => {
    mockFetchStatus(409);

    render(<VictoryPage />);

    expect(await screen.findByTestId('victory-no-session')).toBeVisible();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
