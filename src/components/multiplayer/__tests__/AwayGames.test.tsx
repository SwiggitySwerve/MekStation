import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import type { IAwayGame } from '@/lib/multiplayer/awayGame';

import { DIFFERENT_GAME } from '@/lib/multiplayer/homeDoorGame';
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
  const onJoined = jest.fn();
  render(<AwayGames onJoined={onJoined} />);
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
  expect(onJoined).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Open the Game' }));
  await waitFor(() => expect(window.open).toHaveBeenCalledTimes(2));
  expect(onJoined).toHaveBeenCalledTimes(1);
  // The code works for this opening of the door only.
  expect(screen.getByLabelText('Code')).toHaveValue('');
});

it('shows the reason when the host refuses', async () => {
  refusal = 'That code is not right.';
  const onJoined = jest.fn();
  render(<AwayGames onJoined={onJoined} />);
  fillAndJoin();
  expect(await screen.findByText(refusal)).toBeVisible();
  expect(onJoined).not.toHaveBeenCalled();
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
  expect(
    screen.getByText('A copy of each battle is kept here once it is over.'),
  ).toBeVisible();
  const open = within(first).getByRole('button', {
    name: 'Open the Game as Robin',
  });
  expect(open).toHaveAccessibleDescription(/Robin/);
  expect(open).toAppearBefore(
    screen.getByRole('button', { name: 'Join a Different Game by Invitation' }),
  );
  expect(onHasReturn).toHaveBeenLastCalledWith(true);
  expect(container.querySelector('button.bg-accent')).toBeNull();
  rerender(<AwayGames onHasReturn={onHasReturn} secondary />);
  expect(container.querySelector('button.bg-accent')).toBeNull();
  fireEvent.click(open);
  await waitFor(() =>
    expect(window.open).toHaveBeenCalledWith(URL_OF_GAME, '_blank', 'noopener'),
  );
  expect(posted).toEqual([{ matchId: game.matchId }]);
  expect(screen.getByLabelText('Your Name')).toHaveValue('Dana');
});

it.each(['following', 'needs-code'] as const)(
  'keeps the single saved host legible when %s',
  async (state) => {
    games = [{ ...game, state }];
    render(<AwayGames />);
    expect(await screen.findByText(/Host at 192.168.1.20/)).toHaveClass(
      'text-base',
    );
    if (state === 'needs-code')
      expect(
        screen.getByText(/Ask the host for a new Home Network code/),
      ).toHaveClass('text-balance');
  },
);

it('keeps a failed return beside the saved seat, ahead of its action', async () => {
  games = [game];
  refusal = 'The host is not answering.';
  render(<AwayGames />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open the Game' }));
  expect(await screen.findByText(refusal)).toAppearBefore(
    screen.getByRole('button', { name: 'Open the Game' }),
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
  const mainAction = within(first).getByRole('button', {
    name: 'Enter Code for Lee',
  });
  expect(mainAction).not.toHaveClass('bg-accent');
  expect(mainAction).toAppearBefore(
    screen.getByRole('button', { name: 'Join a Different Game by Invitation' }),
  );
  const row = within(second);
  expect(row.getByRole('heading', { name: 'Return as Robin' })).toBeVisible();
  expect(row.getByText('Invitation Needed')).toBeVisible();
  expect(
    row.getByText(/Ask the host for a new Home Network code/),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Open the Game' })).toBeNull();
  fireEvent.click(mainAction);
  const code = screen.getByLabelText('Code');
  fireEvent.change(code, { target: { value: 'OLD CODE' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enter Code for Robin' }));
  expect(posted).toEqual([]);
  expect(screen.getByLabelText('Address')).toHaveValue(game.address);
  expect(screen.getByLabelText('Your Name')).toHaveValue('Robin');
  expect(code).toHaveValue('');
  expect(code).toHaveFocus();
  fireEvent.change(code, { target: { value: 'ABCD EFGH' } });
  const join = screen.getByRole('button', { name: 'Join Game as Robin' });
  expect(join).toHaveClass('bg-accent');
  expect(
    screen.getByRole('button', { name: 'Enter Code for Lee' }),
  ).not.toHaveClass('bg-accent');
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
  fireEvent.click(screen.getByRole('button', { name: 'Join Game as Robin' }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(await screen.findByText(/different game/)).toBeVisible();
  expect(window.open).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Join a Different Game by Invitation' }),
  );
  expect(screen.getByLabelText('Code')).toHaveValue('');
  fillAndJoin();
  await waitFor(() => expect(window.open).toHaveBeenCalledTimes(1));
  expect(posted[1]).not.toHaveProperty('returnMatchId');
});

it('puts the mismatch before retry and switching, even if the saved row disappears', async () => {
  useIdentityStore.setState({ suggestedName: 'Dana' });
  games = [{ ...game, matchId: 'chosen', state: 'needs-code' }];
  render(<AwayGames />);
  fireEvent.click(await screen.findByRole('button', { name: 'Enter Code' }));
  const code = screen.getByLabelText('Code');
  expect(code).toHaveFocus();
  fireEvent.change(code, { target: { value: 'ABCD EFGH' } });
  fireEvent.click(screen.getByRole('button', { name: 'Join Game as Robin' }));
  const warning = await screen.findByText(/The host has a different game open/);
  expect(warning).toAppearBefore(code);
  const retry = screen.getByRole('button', { name: 'Retry as Robin' });
  expect(retry).toHaveAccessibleDescription(/different game open/);
  expect(retry).not.toHaveClass('bg-accent');
  expect(screen.queryByRole('button', { name: 'Join Game' })).toBeNull();
  expect(
    screen.getByRole('heading', { name: 'Return as Robin' }),
  ).toAppearBefore(warning);
  expect(warning).toAppearBefore(retry);
  const other = screen.getByRole('button', {
    name: 'Join a Different Game by Invitation',
  });
  expect(warning).toAppearBefore(other);
  expect(other).toHaveClass('border-transparent');
  fireEvent.click(retry);
  await waitFor(() => expect(posted).toHaveLength(2));
  expect(posted[1]).toMatchObject({ returnMatchId: 'chosen', name: 'Robin' });
  expect(window.open).not.toHaveBeenCalled();
  await screen.findByText(/The host has a different game open/);
  fireEvent.click(other);
  expect(
    screen.getByRole('heading', { name: 'Join With Another Invitation' }),
  ).toAppearBefore(code);
  expect(screen.getByLabelText('Address')).toHaveFocus();
  expect(screen.getByLabelText('Address')).toHaveValue('');
  expect(screen.getByLabelText('Your Name')).toHaveValue('Dana');
  expect(screen.getByText(/Check your name/)).toBeVisible();
  expect(code).toHaveValue('');
  expect(screen.queryByText(/different game open/)).toBeNull();
  expect(posted).toHaveLength(2);
});

it('distinguishes saved seats sharing a host without favouring a different game', async () => {
  games = [
    {
      ...game,
      displayName: 'Blair',
      matchId: 'newer',
      joinedAt: '2026-12-25T12:00:00.000Z',
    },
    { ...game, state: 'needs-code' },
  ];
  const { container } = render(<AwayGames />);
  const open = await screen.findByRole('button', {
    name: 'Open the Game as Blair',
  });
  const enter = screen.getByRole('button', { name: 'Enter Code for Robin' });
  expect(open).toHaveAccessibleDescription(/Dec 25/);
  expect(enter).toHaveAccessibleDescription(/Dec 24/);
  expect(container.querySelector('button.bg-accent')).toBeNull();
  expect(enter).toAppearBefore(
    screen.getByText(/A copy of each battle is kept/),
  );
  expect(screen.queryByRole('textbox', { name: 'Code' })).toBeNull();
  fireEvent.click(enter);
  const form = screen.getByRole('form', { name: 'Return as Robin' });
  expect(within(form).getByLabelText('Code')).toHaveFocus();
  expect(within(form).getByLabelText('Code')).toHaveAccessibleDescription(
    /Home Network/,
  );
  expect(form).toAppearBefore(
    screen.getByRole('button', { name: 'Open the Game as Blair' }),
  );
  expect(posted).toEqual([]);
});

it('keeps a single return primary and offers a separate fresh invitation without sending it', async () => {
  useIdentityStore.setState({ suggestedName: 'Dana' });
  games = [{ ...game, state: 'needs-code' }];
  const { rerender } = render(<AwayGames />);
  const enter = await screen.findByRole('button', { name: 'Enter Code' });
  expect(enter).toHaveClass('bg-accent');
  expect(screen.queryByRole('textbox', { name: 'Address' })).toBeNull();
  rerender(<AwayGames secondary />);
  expect(enter).not.toHaveClass('bg-accent');
  fireEvent.click(
    screen.getByRole('button', { name: 'Join a Different Game by Invitation' }),
  );
  const form = screen.getByRole('form', {
    name: 'Join With Another Invitation',
  });
  expect(within(form).getByLabelText('Address')).toHaveFocus();
  expect(within(form).getByLabelText('Your Name')).toHaveValue('Dana');
  expect(form).toAppearBefore(
    screen.getByRole('button', { name: 'Enter Code for Robin' }),
  );
  expect(posted).toEqual([]);
});

it('explains the filled code after a mismatch and reports a failed retry without switching seats', async () => {
  games = [
    { ...game, matchId: 'other', displayName: 'Blair' },
    { ...game, state: 'needs-code' },
  ];
  refusal = DIFFERENT_GAME;
  render(<AwayGames />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Enter Code for Robin' }),
  );
  const code = screen.getByLabelText('Code');
  fireEvent.change(code, { target: { value: 'ABCD EFGH' } });
  fireEvent.click(screen.getByRole('button', { name: /^Join Game/ }));
  const retry = await screen.findByRole('button', { name: 'Retry as Robin' });
  expect(code).toHaveValue('ABCD EFGH');
  expect(code).toHaveAccessibleDescription(
    /change the code only if the host gives you another/i,
  );
  expect(screen.queryByText(/enter the new Home Network code/i)).toBeNull();
  const alternative = screen.getByRole('button', {
    name: 'Open the Game as Blair',
  });
  expect(screen.getByText('No code needed.')).toAppearBefore(alternative);
  expect(alternative).toHaveAccessibleDescription(/No code needed.*Host at/);
  expect(retry).toHaveAccessibleDescription(/retry when the host confirms/i);
  fireEvent.click(retry);
  expect(await screen.findByText('Still a Different Game')).toBeVisible();
  expect(posted).toEqual([
    expect.objectContaining({ returnMatchId: game.matchId }),
    posted[0],
  ]);
  expect(window.open).not.toHaveBeenCalled();
  refusal = null;
  fireEvent.click(
    screen.getByRole('button', { name: 'Open the Game as Blair' }),
  );
  await waitFor(() => expect(window.open).toHaveBeenCalledTimes(1));
  expect(posted[2]).toEqual({ matchId: 'other' });
});

it('keeps the selected campaign details with its form and the other saved action before its details', async () => {
  games = [
    {
      ...game,
      displayName: 'Blair',
      matchId: 'other',
      joinedAt: '2026-12-25T12:00:00.000Z',
    },
    {
      ...game,
      state: 'needs-code',
      kind: 'campaign',
      campaignKeptAt: game.joinedAt,
      savedBattles: 2,
      notice: 'Some turns may differ.',
    },
  ];
  render(<AwayGames />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Enter Code for Robin' }),
  );
  const code = screen.getByLabelText('Code');
  expect(screen.getByText(/Dec 24/)).toAppearBefore(code);
  expect(
    screen.getByText(/2 battles are in your Replay Library/),
  ).toBeVisible();
  expect(screen.getByText('Some turns may differ.')).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Read the Campaign' }),
  ).toHaveAttribute('href', '/multiplayer/joined/match-1');
  expect(screen.queryByRole('heading', { name: 'Saved as Robin' })).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Join Game as Robin' }),
  ).toHaveAccessibleDescription(/code is required/i);
  const saved = screen.getByRole('heading', { name: 'Saved Games' });
  const open = screen.getByRole('button', { name: 'Open the Game as Blair' });
  expect(saved).toAppearBefore(open);
  expect(open).toAppearBefore(screen.getByText(/Dec 25/));
  expect(open).toHaveAccessibleDescription(/No code needed/);
  expect(
    screen.getByRole('list', { name: 'Games You Joined' }).children,
  ).toHaveLength(1);
});

it('labels another invitation and keeps both saved choices available under the new name', async () => {
  useIdentityStore.setState({ suggestedName: 'Dana' });
  games = [
    { ...game, displayName: 'Blair', matchId: 'other' },
    { ...game, state: 'needs-code' },
  ];
  render(<AwayGames />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Join a Different Game/ }),
  );
  expect(
    screen.getByRole('heading', { name: /another invitation/i }),
  ).toBeVisible();
  expect(screen.getByLabelText('Your Name')).toHaveAccessibleDescription(
    /check your name/i,
  );
  expect(screen.getByLabelText('Your Name')).toHaveValue('Dana');
  const join = screen.getByRole('button', { name: 'Join Game' });
  expect(join).toHaveAccessibleDescription(/address and code are required/i);
  expect(join).not.toHaveClass('bg-accent');
  const saved = screen.getByRole('heading', { name: 'Saved Games' });
  expect(join).toAppearBefore(saved);
  expect(saved).toAppearBefore(
    screen.getByRole('button', { name: 'Open the Game as Blair' }),
  );
  const robin = screen.getByRole('button', { name: 'Enter Code for Robin' });
  const invitation = screen.getByText(
    /Ask the host for a new Home Network code/,
  );
  expect(invitation).toAppearBefore(robin);
  expect(robin).toHaveAccessibleDescription(/Home Network code.*Host at/);
  expect(robin).toAppearBefore(
    within(screen.getByTestId('away-game-match-1')).getByText(/Host at/),
  );
  fireEvent.click(robin);
  expect(screen.getByLabelText('Your Name')).toHaveValue('Robin');
  expect(screen.getByLabelText('Code')).toHaveFocus();
  expect(posted).toEqual([]);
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
  expect(
    screen.getAllByRole('button', { name: /^Open the Game/ }),
  ).toHaveLength(1);
  expect(screen.getByText(/2 battles are in your Replay/)).toBeVisible();
  expect(screen.getByText(/Trying again automatically/)).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Read the Campaign' }),
  ).toHaveAttribute('href', '/multiplayer/joined/m4');
  expect(screen.getAllByRole('button', { name: /^Enter Code/ })).toHaveLength(
    1,
  );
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
