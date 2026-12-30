/** Matches between players, deleting a replay, and opening one by address. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import React from 'react';

import type { IReplayManifestEntry } from '@/lib/replay-library/types';

import { GameSide, ReplaySource } from '@/types/gameplay';

import ReplayLibraryPage from '../ReplayLibraryPage';

const mockReplace = jest.fn();
let mockQuery: Record<string, string> = {};

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: mockQuery,
    push: jest.fn(),
    replace: mockReplace,
  }),
}));
jest.mock('@/components/quickgame/QuickGameReplayPanel', () => ({
  QuickGameReplayPanel: ({
    gameId,
    onClose,
  }: {
    gameId: string;
    onClose: () => void;
  }) => (
    <div data-testid="replay-panel">
      {gameId}
      <button data-testid="back-to-library" onClick={onClose} />
    </div>
  ),
}));

const match: IReplayManifestEntry = {
  id: 'match-1',
  replaySource: ReplaySource.PvP,
  path: 'pvp/match-1.jsonl',
  createdAt: '2026-12-24T10:00:00.000Z',
  turns: 4,
  winner: GameSide.Opponent,
  bvTotal: 3000,
  playerName: 'Alice',
  opponentName: 'Bob',
  matchId: 'match-1',
};

let deleteStatus = 200;
const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
  const status = init?.method === 'DELETE' ? deleteStatus : 200;
  return {
    ok: status < 300,
    status,
    json: async () =>
      url === '/api/replay-library'
        ? { entries: [match], total: 1 }
        : { events: [] },
  };
});

beforeEach(() => {
  mockQuery = {};
  mockReplace.mockClear();
  fetchMock.mockClear();
  deleteStatus = 200;
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(cleanup);

/** Renders the page and lets the list load. */
async function open(): Promise<void> {
  await act(async () => {
    render(<ReplayLibraryPage />);
  });
}

/** Presses the element and lets what follows finish. */
async function press(element: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(element);
  });
}

/** Chooses Delete on the row and answers the question. */
async function deleteRow(): Promise<void> {
  await press(screen.getByLabelText('More Actions for Alice vs Bob'));
  await press(screen.getByRole('menuitem', { name: 'Delete' }));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await press(screen.getByRole('button', { name: 'Delete Replay' }));
}

it('names both players and the winner, never Victory or Defeat', async () => {
  await open();

  const row = screen.getByTestId('replay-row-match-1');
  expect(row).toHaveTextContent('Alice vs Bob');
  expect(row).toHaveTextContent('Bob wins');
  expect(row).toHaveTextContent('Multiplayer');
  expect(row).not.toHaveTextContent(/victory|defeat/i);
  expect(row.querySelectorAll('[data-icon-name="trophy"]')).toHaveLength(1);
  expect(row.querySelector('[data-icon-name="players"]')).not.toBeNull();
});

it('deletes a replay after the question', async () => {
  await open();

  await deleteRow();

  expect(fetchMock).toHaveBeenLastCalledWith(
    '/api/replay-library/pvp/match-1',
    { method: 'DELETE' },
  );
  expect(screen.queryByTestId('replay-row-match-1')).not.toBeInTheDocument();
});

it('keeps the row and says why when the delete is refused', async () => {
  deleteStatus = 429;
  await open();

  await deleteRow();

  expect(screen.getByTestId('delete-confirm-dialog')).toHaveTextContent(
    'Too many deletes. Try again in a minute.',
  );
  expect(screen.getByTestId('replay-row-match-1')).toBeInTheDocument();
});

it('opens the replay its address names and drops the name on the way back', async () => {
  mockQuery = { replay: 'match-1' };

  await open();

  expect(await screen.findByTestId('replay-panel')).toHaveTextContent(
    'match-1',
  );
  await press(screen.getByTestId('back-to-library'));
  expect(mockReplace).toHaveBeenCalledWith('/replay-library', undefined, {
    shallow: true,
  });
});

it('says so when the replay its address names is gone', async () => {
  mockQuery = { replay: 'match-9' };

  await open();

  expect(screen.getByTestId('replay-missing')).toHaveTextContent(
    'This replay is not in the library.',
  );
  expect(screen.getByTestId('replay-row-match-1')).toBeInTheDocument();
});
