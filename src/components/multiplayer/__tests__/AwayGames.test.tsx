import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import type { IAwayGame } from '@/lib/multiplayer/awayGame';

import { DEVICE_WAIT_MS } from '@/lib/multiplayer/homeDoorDevices';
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
let waiting: boolean;
const posted: unknown[] = [];

beforeEach(() => {
  useIdentityStore.setState(useIdentityStore.getInitialState(), true);
  games = [];
  waiting = false;
  useIdentityStore.setState({
    hasIdentity: true,
    asksPassword: false,
    lacksPassword: false,
  });
  refusal = null;
  posted.length = 0;
  window.open = jest.fn();
  global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'POST')
      return { ok: true, json: async () => ({ games }) };
    const body = JSON.parse(String(init.body)) as {
      matchId?: string;
      action?: string;
    };
    posted.push(body);
    if (refusal) return { ok: false, json: async () => ({ error: refusal }) };
    if (waiting && body.action)
      return {
        ok: true,
        json: async () => ({ requestId: 'id', word: 'Cedar' }),
      };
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
    await screen.findByRole('heading', { name: 'Return as Robin' }),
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

it('leads with the saved seat and opens it without using the device name or a code', async () => {
  useIdentityStore.setState({ suggestedName: 'Dana' });
  games = [
    ...Array.from({ length: 5 }, (_, i) => ({
      ...game,
      matchId: String(i),
      state: 'finished' as const,
    })),
    { ...game, matchId: 'other', displayName: 'Lee', state: 'needs-code' },
    game,
  ];
  const onHasReturn = jest.fn();
  const { rerender, container } = render(
    <AwayGames onHasReturn={onHasReturn} />,
  );
  const list = await screen.findByRole('list', { name: 'Games You Joined' });
  const first = within(list).getAllByRole('listitem')[0];
  expect(
    within(first).getByRole('heading', { name: 'Return as Robin' }),
  ).toBeVisible();
  expect(first).toHaveTextContent(game.address);
  expect(first).toHaveTextContent('No code needed.');
  expect(first).toHaveTextContent(
    'A copy of each battle is kept here once it is over.',
  );
  const open = within(first).getByRole('button', { name: 'Open the Game' });
  expect(open).toHaveAccessibleDescription(/Robin/);
  expect(open).toAppearBefore(screen.getByLabelText('Address'));
  expect(onHasReturn).toHaveBeenLastCalledWith(true);
  expect([...container.querySelectorAll('button.bg-accent')]).toEqual([open]);
  rerender(<AwayGames onHasReturn={onHasReturn} secondary />);
  expect(container.querySelector('button.bg-accent')).toBeNull();
  fireEvent.click(open);
  await waitFor(() =>
    expect(window.open).toHaveBeenCalledWith(URL_OF_GAME, '_blank', 'noopener'),
  );
  expect(posted).toEqual([{ matchId: game.matchId }]);
  expect(screen.getByLabelText('Your Name')).toHaveValue('Dana');
});

it('keeps a failed return beside the saved seat, ahead of the new join form', async () => {
  games = [game];
  refusal = 'The host is not answering.';
  render(<AwayGames />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open the Game' }));
  expect(await screen.findByText(refusal)).toAppearBefore(
    screen.getByLabelText('Address'),
  );
  expect(window.open).not.toHaveBeenCalled();
});

it('asks for a fresh invitation and prepares only the chosen game for code entry', async () => {
  games = [
    {
      ...game,
      state: 'needs-code',
      displayName: 'Lee',
      matchId: 'other',
      address: '192.168.1.9:3816',
    },
    { ...game, state: 'needs-code' },
  ];
  render(<AwayGames />);
  const list = await screen.findByRole('list', { name: 'Games You Joined' });
  const [first, second] = within(list).getAllByRole('listitem');
  const mainAction = within(first).getByRole('button', { name: 'Enter Code' });
  expect(mainAction).toHaveClass('bg-accent');
  expect(mainAction).toAppearBefore(screen.getByLabelText('Address'));
  const row = within(second);
  expect(row.getByRole('heading', { name: 'Return as Robin' })).toBeVisible();
  expect(row.getByText('Invitation Needed')).toBeVisible();
  expect(
    row.getByText(/Ask the host for a new Home Network code/),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Open the Game' })).toBeNull();
  const code = screen.getByLabelText('Code');
  fireEvent.change(code, { target: { value: 'OLD CODE' } });
  fireEvent.click(row.getByRole('button', { name: 'Enter Code' }));
  expect(posted).toEqual([]);
  expect(screen.getByLabelText('Address')).toHaveValue(game.address);
  expect(screen.getByLabelText('Your Name')).toHaveValue('Robin');
  expect(code).toHaveValue('');
  expect(code).toHaveFocus();
  fireEvent.change(code, { target: { value: 'ABCD EFGH' } });
  const join = screen.getByRole('button', { name: 'Join Game' });
  expect(join).toHaveClass('bg-accent');
  expect(mainAction).not.toHaveClass('bg-accent');
  fireEvent.click(join);
  await waitFor(() => expect(window.open).toHaveBeenCalled());
  expect(posted[0]).toEqual({
    address: game.address,
    name: 'Robin',
    code: 'ABCD EFGH',
    returnMatchId: game.matchId,
  });
});

it('never opens a different game on a saved return and can start a separate join', async () => {
  games = [{ ...game, matchId: 'chosen', state: 'needs-code' }];
  render(<AwayGames />);
  fireEvent.click(await screen.findByRole('button', { name: 'Enter Code' }));
  fireEvent.change(screen.getByLabelText('Code'), {
    target: { value: 'ABCD EFGH' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Join Game' }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(await screen.findByText(/different game/)).toBeVisible();
  expect(window.open).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Join a Different Game' }),
  );
  expect(screen.getByLabelText('Code')).toHaveValue('');
  fillAndJoin();
  await waitFor(() => expect(window.open).toHaveBeenCalledTimes(1));
  expect(posted[1]).not.toHaveProperty('returnMatchId');
});

it('keeps joining first when the only saved battle is over', async () => {
  games = [{ ...game, state: 'finished' }];
  const onHasReturn = jest.fn();
  render(<AwayGames onHasReturn={onHasReturn} />);
  const finished = await screen.findByText(/is in your Replay Library/);
  const join = screen.getByRole('button', { name: 'Join Game' });
  expect(join).toAppearBefore(finished);
  expect(onHasReturn).toHaveBeenLastCalledWith(false);
  expect(screen.queryByRole('heading', { name: /Return as/ })).toBeNull();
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
      campaignKeptAt: game.joinedAt,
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
  expect(screen.getByText(/Trying again automatically/)).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Read the Campaign' }),
  ).toHaveAttribute('href', '/multiplayer/joined/m4');
  expect(screen.getAllByRole('button', { name: 'Enter Code' })).toHaveLength(1);
  expect(screen.getByText('May differ.')).toBeVisible();
});

it('asks the host for the selected return only, even for an immediately recognized device', async () => {
  games = [{ ...game, matchId: 'chosen', state: 'needs-code' }];
  render(<AwayGames />);
  fireEvent.click(await screen.findByRole('button', { name: 'Enter Code' }));
  fireEvent.click(screen.getByRole('button', { name: 'Ask to Join' }));
  await waitFor(() =>
    expect(posted[0]).toMatchObject({ action: 'ask', returnMatchId: 'chosen' }),
  );
  expect(await screen.findByText(/different game/)).toBeVisible();
  expect(window.open).not.toHaveBeenCalled();
});

function askToJoin(): void {
  const address = screen.getByLabelText('Address');
  fireEvent.change(screen.getByLabelText('Your Name'), {
    target: { value: 'Robin' },
  });
  fireEvent.change(address, { target: { value: '8.8.8.8' } });
  expect(screen.queryByRole('button', { name: 'Ask to Join' })).toBeNull();
  fireEvent.change(address, { target: { value: '192.168.1.20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ask to Join' }));
}

it('shows the check word until Allowed, then opens the game without a code', async () => {
  jest.useFakeTimers();
  try {
    waiting = true;
    render(<AwayGames />);
    askToJoin();
    expect(await screen.findByTestId('away-check-word')).toHaveTextContent(
      'Cedar',
    );
    expect(window.open).not.toHaveBeenCalled();
    waiting = false;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(window.open).toHaveBeenCalledWith(URL_OF_GAME, '_blank', 'noopener');
    expect(posted).toEqual([
      { action: 'ask', name: 'Robin', address: '192.168.1.20' },
      { action: 'check', requestId: 'id' },
      { matchId: 'match-1' },
    ]);
    expect(screen.queryByText('Cedar')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

it('opens a remembered device immediately and keeps the code option when refused', async () => {
  refusal = 'Ask the host to let you back in.';
  render(<AwayGames />);
  askToJoin();
  expect(await screen.findByText(refusal)).toBeVisible();
  expect(screen.getByLabelText('Code')).toBeVisible();
  refusal = null;
  askToJoin();
  await waitFor(() => expect(window.open).toHaveBeenCalledTimes(1));
});

it('collects a late approval on the first poll after two minutes', async () => {
  jest.useFakeTimers();
  try {
    waiting = true;
    render(<AwayGames />);
    askToJoin();
    await screen.findByTestId('away-check-word');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(119_500);
      waiting = false;
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(window.open).toHaveBeenCalledWith(URL_OF_GAME, '_blank', 'noopener');
  } finally {
    jest.useRealTimers();
  }
});

it('stops asking after the pickup window and leaves the code form available', async () => {
  jest.useFakeTimers();
  try {
    waiting = true;
    render(<AwayGames />);
    askToJoin();
    await screen.findByTestId('away-check-word');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(DEVICE_WAIT_MS + 1);
    });
    expect(screen.queryByTestId('away-check-word')).toBeNull();
    const count = posted.length;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(posted).toHaveLength(count);
    expect(screen.getByLabelText('Code')).toBeVisible();
    expect(window.open).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it('sends a device password only to start approval, then stops polling on cancel', async () => {
  jest.useFakeTimers();
  try {
    waiting = true;
    useIdentityStore.setState({ asksPassword: true });
    render(<AwayGames />);
    fireEvent.change(screen.getByLabelText('Address'), {
      target: { value: '192.168.1.20' },
    });
    fireEvent.change(screen.getByLabelText('Your Name'), {
      target: { value: 'Robin' },
    });
    fireEvent.change(screen.getByLabelText('Device Password'), {
      target: { value: 'local-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ask to Join' }));
    await screen.findByTestId('away-check-word');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2500);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(posted).toEqual([
      {
        action: 'ask',
        address: '192.168.1.20',
        name: 'Robin',
        password: 'local-password',
      },
      { action: 'check', requestId: 'id' },
    ]);
    expect(screen.getByLabelText('Device Password')).toHaveValue('');
    expect(window.open).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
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
