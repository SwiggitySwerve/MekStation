/** Match History: its states, what each row offers, Show All and Delete. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IMatchHistoryRow } from '@/lib/multiplayer/matchHistoryTypes';

import { MatchHistory } from '../MatchHistory';

const row = (over: Partial<IMatchHistoryRow> = {}): IMatchHistoryRow => ({
  matchId: 'm1',
  endedAt: '2026-12-20T18:00:00.000Z',
  layout: '1v1',
  sides: [['Hana'], ['Gus']],
  result: { kind: 'won' },
  campaignMission: false,
  replaySaved: true,
  canDelete: true,
  ...over,
});

const reply = (status: number, body: object) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

const realFetch = globalThis.fetch;
const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

const show = () => render(<MatchHistory wireToken="wire" />);

describe('MatchHistory', () => {
  it('says it is loading, then that nothing is finished', async () => {
    fetchMock.mockResolvedValue(reply(200, { matches: [], more: false }));
    show();
    expect(screen.getByText('Loading match history...')).toBeInTheDocument();
    expect(await screen.findByText('No Finished Battles')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/multiplayer/history?limit=10',
      { headers: { Authorization: 'Bearer wire' } },
    );
  });

  it('shows why it could not load and tries again', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(500, { error: 'disk full' }))
      .mockResolvedValue(reply(200, { matches: [row()], more: false }));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The match history could not be loaded. Check that MekStation is running, then try again.',
    );
    expect(screen.queryByText('No Finished Battles')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await screen.findByText('Hana vs Gus')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the result, the players, the size and what may be done', async () => {
    fetchMock.mockResolvedValue(
      reply(200, {
        matches: [
          row(),
          row({
            matchId: 'm2',
            layout: null,
            campaignMission: true,
            result: { kind: 'winner', players: ['Gus'] },
            replaySaved: false,
            canDelete: false,
          }),
        ],
        more: false,
      }),
    );
    show();
    const [mine, theirs] = await screen.findAllByTestId('match-history-row');
    expect(within(mine!).getByText('Victory')).toBeInTheDocument();
    expect(within(mine!).getByText(/1 vs 1 · Dec 20, 2026/)).toBeVisible();
    expect(
      within(mine!).getByRole('link', { name: /^Watch Hana vs Gus/ }),
    ).toHaveAttribute('href', '/replay-library?replay=m1');
    const winner = within(theirs!).getByText('Winner:').closest('p');
    expect(winner).toHaveTextContent('Winner: Gus');
    expect(winner!.querySelector('[data-icon-name="trophy"]')).not.toBeNull();
    expect(within(theirs!).getByText(/Campaign Mission/)).toBeInTheDocument();
    expect(within(theirs!).queryByRole('link')).toBeNull();
    expect(within(theirs!).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show All' })).toBeNull();
  });

  it('asks for the newest ten and for all after Show All', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, { matches: [row()], more: true }))
      .mockResolvedValue(
        reply(200, {
          matches: [row(), row({ matchId: 'm2', sides: [['Ida'], ['Gus']] })],
          more: false,
        }),
      );
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Show All' }));
    expect(await screen.findByText('Ida vs Gus')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/multiplayer/history', {
      headers: { Authorization: 'Bearer wire' },
    });
    expect(screen.queryByRole('button', { name: 'Show All' })).toBeNull();
  });

  const askToDelete = async () => {
    fireEvent.click(
      await screen.findByRole('button', { name: /^Delete Hana vs Gus/ }),
    );
    return screen.getByRole('dialog');
  };

  it('asks before deleting, then reads the list again', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, { matches: [row()], more: false }))
      .mockResolvedValueOnce(reply(200, { ok: true }))
      .mockResolvedValue(reply(200, { matches: [], more: false }));
    show();
    const dialog = await askToDelete();
    expect(dialog).toHaveTextContent(
      'The battle and its replay are gone for everyone.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Delete Battle' }),
    );
    expect(await screen.findByText('No Finished Battles')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/multiplayer/history/m1',
      { method: 'DELETE', headers: { Authorization: 'Bearer wire' } },
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the dialog open with the reason when the server refuses', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, { matches: [row()], more: false }))
      .mockResolvedValue(reply(409, { error: 'Not finished yet.' }));
    show();
    const dialog = await askToDelete();
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Delete Battle' }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Not finished yet.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Hana vs Gus')).toBeInTheDocument();
  });
});
