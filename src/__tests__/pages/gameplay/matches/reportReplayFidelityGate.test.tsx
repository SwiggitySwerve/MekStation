/**
 * Row 2.1.7 (D-8 reader side): the match report page declares this
 * build's reader maximum, and a 409 reload-required answer reaches the
 * existing error branch, which shows `body.error` verbatim. That branch is
 * unchanged since v2.1.3, so this is also what a v2.1.3 tab shows.
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
 */

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import MatchReportPage from '@/pages/gameplay/matches/[id]';
import {
  REPLAY_FIDELITY_READER_MAX_QUERY,
  REPLAY_FIDELITY_RELOAD_REASON,
} from '@/types/gameplay/ReplayFidelityVersion';

jest.mock('next/router', () => ({
  useRouter: () => ({
    replace: jest.fn(),
    push: jest.fn(),
    query: { id: 'match-fidelity' },
    pathname: '/gameplay/matches/[id]',
    isReady: true,
  }),
}));

function mockFetch(status: number, body: unknown): jest.Mock {
  const fetchMock = jest.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }));
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  return fetchMock;
}

describe('match report replay-fidelity reader gate (row 2.1.7)', () => {
  it("sends this build's reader maximum", async () => {
    const fetchMock = mockFetch(409, { error: REPLAY_FIDELITY_RELOAD_REASON });

    render(<MatchReportPage />);

    await screen.findByTestId('match-report-error');
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/matches/match-fidelity?${REPLAY_FIDELITY_READER_MAX_QUERY}`,
    );
  });

  it('rejects a success response with a missing required battle selection', async () => {
    mockFetch(200, {
      log: [
        {
          type: 'game_created',
          payload: { replayFidelityVersion: 3, config: {}, units: [] },
        },
      ],
    });
    render(<MatchReportPage />);
    expect(await screen.findByTestId('match-report-error')).toHaveTextContent(
      'battle opening',
    );
  });

  it('shows the reload reason from a 409 answer in the existing error panel', async () => {
    mockFetch(409, { error: REPLAY_FIDELITY_RELOAD_REASON });

    render(<MatchReportPage />);

    const panel = await screen.findByTestId('match-report-error');
    expect(panel).toHaveTextContent('Could not load match report');
    expect(panel).toHaveTextContent(
      'reload-required: Reload this tab to open this match.',
    );
  });
});
