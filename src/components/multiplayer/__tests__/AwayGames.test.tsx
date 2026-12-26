import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import type { IAwayGame } from '@/lib/multiplayer/awayGame';

import { useIdentityStore } from '@/stores/useIdentityStore';

import { AwayGames } from '../AwayGames';

const game: IAwayGame = {
  matchId: 'match-1',
  kind: 'battle',
  address: '192.168.1.20:3816',
  displayName: 'Robin',
  joinedAt: '2026-12-24T12:00:00.000Z',
  state: 'following',
  savedBattles: 0,
  campaignKeptAt: null,
  notice: null,
};
const URL_OF_GAME = 'http://192.168.1.20:3816/door/enter?pass=x';

let games: IAwayGame[];
let refusal: string | null;
const posted: unknown[] = [];

beforeEach(() => {
  useIdentityStore.setState(useIdentityStore.getInitialState(), true);
  games = [];
  refusal = null;
  posted.length = 0;
  window.open = jest.fn();
  global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'POST')
      return { ok: true, json: async () => ({ games }) };
    const body = JSON.parse(String(init.body)) as { matchId?: string };
    posted.push(body);
    if (refusal) return { ok: false, json: async () => ({ error: refusal }) };
    if (body.matchId)
      return { ok: true, json: async () => ({ url: URL_OF_GAME }) };
    games = [game];
    return { ok: true, json: async () => ({ game }) };
  }) as unknown as typeof fetch;
});

function fillAndJoin(): void {
  for (const [label, value] of [
    ['Address', '192.168.1.20'],
    ['Code', 'ABCD EFGH'],
    ['Your Name', 'Robin'],
  ] as const)
    fireEvent.change(screen.getByRole('textbox', { name: label }), {
      target: { value },
    });
  fireEvent.click(screen.getByRole('button', { name: 'Join Game' }));
}

it('joins, opens the game in the browser and lists it', async () => {
  render(<AwayGames />);
  fillAndJoin();
  await waitFor(() =>
    expect(window.open).toHaveBeenCalledWith(URL_OF_GAME, '_blank', 'noopener'),
  );
  expect(posted).toEqual([
    { address: '192.168.1.20', code: 'ABCD EFGH', name: 'Robin' },
    { matchId: 'match-1' },
  ]);
  expect(
    await screen.findByText(/A copy of each battle is kept here/),
  ).toBeVisible();
  // The code works for this opening of the door only.
  expect(screen.getByRole('textbox', { name: 'Code' })).toHaveValue('');
});

it('shows the reason when the host refuses', async () => {
  refusal = 'That code is not right.';
  render(<AwayGames />);
  fillAndJoin();
  expect(await screen.findByText(refusal)).toBeVisible();
  expect(window.open).not.toHaveBeenCalled();
});

it('offers to open only a game that answers', async () => {
  games = [
    game,
    { ...game, matchId: 'm2', state: 'finished' },
    { ...game, matchId: 'm3', state: 'needs-code' },
    {
      ...game,
      matchId: 'm4',
      kind: 'campaign',
      state: 'away',
      savedBattles: 2,
      notice: 'May differ.',
    },
  ];
  render(<AwayGames />);
  expect(await screen.findByText(/is in your Replay Library/)).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Open the Game' })).toHaveLength(
    1,
  );
  expect(screen.getByText(/2 battles are in your Replay/)).toBeVisible();
  expect(screen.getByText(/Ask the host to let you back in/)).toBeVisible();
  expect(screen.getByText('May differ.')).toBeVisible();
});

it.each([
  ['R'.repeat(65), 'R'.repeat(64)],
  ['A'.repeat(63) + '🚀', 'A'.repeat(63)],
])(
  'uses a compatible play name at home without changing %s',
  async (displayName, expected) => {
    useIdentityStore.setState({
      hasIdentity: true,
      publicIdentity: { displayName, friendCode: 'ABCD', publicKey: 'AAA' },
      asksPassword: true,
    });
    render(<AwayGames />);
    fireEvent.change(screen.getByLabelText('Address'), {
      target: { value: game.address },
    });
    fireEvent.change(screen.getByLabelText('Code'), {
      target: { value: '12345678' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Join Game' }));
    await waitFor(() => expect(window.open).toHaveBeenCalled());
    expect(posted[0]).toMatchObject({ name: expected });
    expect(screen.getByLabelText('Your Name')).toHaveValue(expected);
    expect(useIdentityStore.getState().publicIdentity?.displayName).toBe(
      displayName,
    );
  },
);
