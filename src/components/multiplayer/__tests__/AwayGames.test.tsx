import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import type { IAwayGame } from '@/lib/multiplayer/awayGame';

import {
  DEVICE_APPROVAL_UNCONFIRMED,
  DEVICE_DECLINED,
  DEVICE_WAIT_MS,
} from '@/lib/multiplayer/homeDoorDevices';
import { BATTLE_STARTED, DIFFERENT_GAME } from '@/lib/multiplayer/homeDoorGame';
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
/** The addresses the browser's tabs were sent to. */
const opened: string[] = [];
const tabs: ReturnType<typeof blankTab>[] = [];

type Post = (...args: unknown[]) => void;
/** The tab whose own script is running; none while this page's runs. */
let running: unknown = null;

/** What a browser gives for `window.open('')` during a click. */
function blankTab() {
  const tab = {
    /** Whether a policy lets a script run in the tab. */
    scripts: true,
    /** The function that a script put in the tab, run as the tab's own. */
    get post(): Post | undefined {
      const text = tab.document.querySelector('script')?.text;
      if (!text || !tab.scripts) return undefined;
      const post = new Function(`${text}; return post;`)() as Post;
      return (...args) => {
        running = tab;
        post(...args);
        running = null;
      };
    },
    closed: false,
    opener: window as Window | null,
    document: document.implementation.createHTMLDocument(),
    /** Another site is in the tab; this page may not read its address. */
    elsewhere: false,
    /** Whether a page of the game is there to answer. */
    answers: true,
    asked: [] as unknown[],
    askedBy: [] as unknown[],
    location: {
      get href() {
        if (tab.elsewhere) throw new DOMException('Blocked', 'SecurityError');
        return 'about:blank';
      },
      replace(url: string) {
        // The game's page must not reach back to this one.
        expect(tab.opener).toBeNull();
        opened.push(url);
        tab.elsewhere = true;
      },
    },
    postMessage(message: unknown, origin: string, [port]: [MessagePort]) {
      tab.asked.push([message, origin]);
      tab.askedBy.push(running);
      if (tab.answers) port.postMessage(true);
    },
    close() {
      tab.closed = true;
    },
  };
  return tab;
}

/** Delivers at once; jsdom has no message channel. */
class FakeChannel {
  port1: { onmessage?: () => void } = {};
  port2 = { postMessage: () => this.port1.onmessage?.() };
}

/** A browser that blocks new tabs, as it does seconds after a click. */
const blockTabs = () => jest.mocked(window.open).mockReturnValue(null);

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
  opened.length = 0;
  tabs.splice(0).forEach((tab) => tab.close());
  Object.assign(global, { MessageChannel: FakeChannel });
  window.open = jest.fn((url) => {
    expect(url).toBe('');
    const tab = blankTab();
    tabs.push(tab);
    return tab as unknown as Window;
  });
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
    ['Invitation Code', 'ABCD EFGH'],
    ['Your Name', 'Robin'],
  ] as const)
    fireEvent.change(screen.getByRole('textbox', { name: label }), {
      target: { value },
    });
  fireEvent.click(screen.getByRole('button', { name: 'Join With Code' }));
}

it('joins, opens the game in the browser and lists it', async () => {
  const onJoined = jest.fn();
  render(<AwayGames onJoined={onJoined} />);
  fillAndJoin();
  await waitFor(() => expect(opened).toEqual([URL_OF_GAME]));
  expect(posted).toEqual([
    { address: '192.168.1.20', code: 'ABCD EFGH', name: 'Robin' },
    { matchId: 'match-1' },
  ]);
  expect(
    await screen.findByRole('heading', { name: 'Return as Robin' }),
  ).toBeVisible();
  expect(onJoined).toHaveBeenCalledTimes(1);
  tabs[0]!.close();
  fireEvent.click(screen.getByRole('button', { name: 'Open as Robin' }));
  await waitFor(() => expect(opened).toHaveLength(2));
  expect(onJoined).toHaveBeenCalledTimes(1);
  // The code works for this opening of the door only.
  expect(screen.getByLabelText('Invitation Code')).toHaveValue('');
});

it('offers a seat request instead of repeating a valid code for a running battle', async () => {
  refusal = BATTLE_STARTED;
  render(<AwayGames />);
  fillAndJoin();
  expect(await screen.findByText(BATTLE_STARTED)).toBeVisible();
  const ask = screen.getByRole('button', { name: 'Ask to Join' });
  const code = screen.getByRole('button', { name: 'Join With Code' });
  expect(ask).toAppearBefore(code);
  expect(ask).toHaveClass('bg-accent');
  expect(ask).toHaveAccessibleDescription(
    /browser you joined with.*move your seat/i,
  );
  expect(code).not.toHaveClass('bg-accent');
  expect(code).toBeDisabled();
  refusal = null;
  waiting = true;
  fireEvent.click(ask);
  expect(await screen.findByTestId('away-check-word')).toBeVisible();
  expect(posted.at(-1)).toEqual({
    action: 'ask',
    name: 'Robin',
    address: '192.168.1.20',
  });
});

it('shows the reason when the host refuses', async () => {
  refusal = 'That code is not right.';
  const onJoined = jest.fn();
  render(<AwayGames onJoined={onJoined} />);
  fillAndJoin();
  expect(await screen.findByText(refusal)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Join With Code' })).toHaveClass(
    'bg-accent',
  );
  expect(onJoined).not.toHaveBeenCalled();
  expect(opened).toEqual([]);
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
  expect(first).toHaveTextContent('Host responded.');
  expect(first).toHaveTextContent('You may need approval again.');
  expect(first).not.toHaveTextContent(/no code needed|remembered/i);
  expect(
    screen.getByText('A copy of each battle is kept here once it is over.'),
  ).toBeVisible();
  const open = within(first).getByRole('button', {
    name: 'Open as Robin',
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
  await waitFor(() => expect(opened).toEqual([URL_OF_GAME]));
  expect(posted).toEqual([{ matchId: game.matchId }]);
  expect(screen.getByLabelText('Your Name')).toHaveValue('Dana');
});

it.each(['following', 'needs-code'] as const)(
  'keeps the single saved host legible when %s',
  async (state) => {
    games = [{ ...game, state }];
    render(<AwayGames />);
    const host = await screen.findByText(/Host at 192.168.1.20/);
    expect(host.closest('.text-sm')).not.toBeNull();
    if (state === 'needs-code')
      expect(
        screen.getByText(/Ask the host for a new invitation code/),
      ).toHaveClass('text-balance');
  },
);

it('keeps a failed return beside the saved seat, ahead of its action', async () => {
  games = [game];
  refusal = 'The host is not answering.';
  render(<AwayGames />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open as Robin' }));
  expect(await screen.findByText(refusal)).toAppearBefore(
    screen.getByRole('button', { name: 'Open as Robin' }),
  );
  expect(opened).toEqual([]);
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
  expect(row.getByText(/Ask the host for a new invitation code/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Open as Robin' })).toBeNull();
  fireEvent.click(mainAction);
  const code = screen.getByLabelText('Invitation Code');
  fireEvent.change(code, { target: { value: 'OLD CODE' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enter Code for Robin' }));
  expect(posted).toEqual([]);
  expect(screen.getByLabelText('Address')).toHaveValue(game.address);
  expect(screen.getByLabelText('Your Name')).toHaveValue('Robin');
  expect(code).toHaveValue('');
  expect(code).toHaveFocus();
  fireEvent.change(code, { target: { value: 'ABCD EFGH' } });
  const join = screen.getByRole('button', { name: 'Join With Code' });
  expect(join).toHaveClass('bg-accent');
  expect(
    screen.getByRole('button', { name: 'Enter Code for Lee' }),
  ).not.toHaveClass('bg-accent');
  fireEvent.click(join);
  await waitFor(() => expect(opened).toHaveLength(1));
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
  fireEvent.change(screen.getByLabelText('Invitation Code'), {
    target: { value: 'ABCD EFGH' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Join With Code' }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(await screen.findByText(/different game/)).toBeVisible();
  expect(opened).toEqual([]);
  fireEvent.click(
    screen.getByRole('button', { name: 'Join a Different Game by Invitation' }),
  );
  expect(screen.getByLabelText('Invitation Code')).toHaveValue('');
  fillAndJoin();
  await waitFor(() => expect(opened).toHaveLength(1));
  expect(posted[1]).not.toHaveProperty('returnMatchId');
});

it('puts the mismatch before retry and switching, even if the saved row disappears', async () => {
  useIdentityStore.setState({ suggestedName: 'Dana' });
  games = [{ ...game, matchId: 'chosen', state: 'needs-code' }];
  render(<AwayGames />);
  fireEvent.click(await screen.findByRole('button', { name: 'Enter Code' }));
  const code = screen.getByLabelText('Invitation Code');
  expect(code).toHaveFocus();
  fireEvent.change(code, { target: { value: 'ABCD EFGH' } });
  fireEvent.click(screen.getByRole('button', { name: 'Join With Code' }));
  const warning = await screen.findByText(/The host has a different game open/);
  expect(warning).toAppearBefore(code);
  const retry = screen.getByRole('button', { name: 'Retry With Code' });
  expect(retry).toHaveAccessibleDescription(/different game open/);
  expect(await screen.findByText(/no longer listed/i)).toAppearBefore(retry);
  expect(retry).toHaveAccessibleDescription(/no longer listed.*selected game/i);
  expect(retry).not.toHaveClass('bg-accent');
  expect(screen.queryByRole('button', { name: 'Join With Code' })).toBeNull();
  expect(
    screen.getByRole('heading', { name: 'Return as Robin' }),
  ).toAppearBefore(warning);
  expect(warning).toAppearBefore(retry);
  const other = screen.getByRole('button', {
    name: 'Join a Different Game by Invitation',
  });
  expect(warning).toAppearBefore(other);
  expect(other).toHaveClass('border-transparent');
  expect(other).toAppearBefore(screen.getByText(/opens in a new tab/));
  expect(other).toHaveClass('scroll-mb-24');
  fireEvent.click(retry);
  await waitFor(() => expect(posted).toHaveLength(2));
  expect(posted[1]).toMatchObject({ returnMatchId: 'chosen', name: 'Robin' });
  expect(opened).toEqual([]);
  await screen.findByText(/Ask the host to open the battle you joined Dec 24/);
  expect(screen.queryByText(/The host has a different game open/)).toBeNull();
  fireEvent.click(other);
  expect(
    screen.getByRole('heading', { name: 'New Invitation' }),
  ).toAppearBefore(code);
  expect(screen.getByLabelText('Address')).toHaveFocus();
  expect(screen.getByLabelText('Address')).toHaveValue('');
  expect(screen.getByLabelText('Your Name')).toHaveValue('Dana');
  expect(screen.getByText(/Check your name/)).toBeVisible();
  expect(code).toHaveValue('');
  expect(screen.queryByText(/different game open/)).toBeNull();
  expect(posted).toHaveLength(2);
});

it('identifies matching seats by join order before their actions and keeps the chosen one on retry', async () => {
  const earlier = { ...game, state: 'needs-code' as const };
  const later = {
    ...earlier,
    matchId: 'private-id',
    joinedAt: '2026-12-24T12:00:02.000Z',
  };
  games = [later, earlier];
  refusal = DIFFERENT_GAME;
  render(<AwayGames />);
  const actions = await screen.findAllByRole('button', {
    name: /^Enter Code for Robin · Battle /,
  });
  expect(actions).toHaveLength(2);
  expect(actions[0]).toHaveAccessibleName('Enter Code for Robin · Battle 2');
  expect(actions[1]).toHaveAccessibleName('Enter Code for Robin · Battle 1');
  expect(actions[0]).toHaveAccessibleDescription(/Battle 2.*Joined Later/);
  expect(actions[1]).toHaveAccessibleDescription(/Battle 1.*Joined Earlier/);
  expect(screen.getByText('Joined Later')).toAppearBefore(actions[0]);
  expect(screen.getByText('Joined Earlier')).toAppearBefore(actions[1]);
  expect(screen.getByTestId('away-games')).not.toHaveTextContent('private-id');
  fireEvent.click(actions[1]);
  const ask = screen.getByRole('button', { name: 'Ask to Join' });
  expect(screen.getByText('Joined Earlier')).toAppearBefore(ask);
  expect(screen.getByText('Joined Later')).toAppearBefore(
    screen.getByRole('button', { name: 'Enter Code for Robin · Battle 2' }),
  );
  fireEvent.click(ask);
  const retry = await screen.findByRole('button', { name: 'Retry as Robin' });
  expect(screen.getByText('Joined Earlier')).toAppearBefore(retry);
  expect(retry.previousElementSibling).toHaveTextContent(
    'Retry when the host confirms.',
  );
  expect(retry).toHaveAccessibleDescription(/Battle 1/);
  expect(screen.getByText('Battle 1')).toAppearBefore(retry);
  expect(screen.queryByText(/no longer listed/i)).toBeNull();
  expect(posted).toEqual([
    expect.objectContaining({ action: 'ask', returnMatchId: earlier.matchId }),
  ]);
  expect(opened).toEqual([]);
});

it.each([game.joinedAt, '2026-12-24T12:00:00.500Z'])(
  'uses local labels when visible join times tie at %s',
  async (joinedAt) => {
    games = [game, { ...game, matchId: 'second', joinedAt }];
    render(<AwayGames />);
    const buttons = await screen.findAllByRole('button', {
      name: /^Open as Robin · Battle /,
    });
    expect(buttons[0]).toHaveAccessibleName('Open as Robin · Battle 1 of 2');
    expect(buttons[1]).toHaveAccessibleName('Open as Robin · Battle 2 of 2');
    expect(buttons[0]).toHaveAccessibleDescription(/Battle 1 of 2/);
    expect(buttons[1]).toHaveAccessibleDescription(/Battle 2 of 2/);
    expect(screen.queryByText(/Joined Earlier|Joined Later/)).toBeNull();
  },
);

it('keeps same-name actions distinct across hosts and opens the indicated game', async () => {
  games = [
    game,
    {
      ...game,
      matchId: 'second',
      address: '192.168.1.30:3816',
      joinedAt: '2026-12-25T12:00:00.000Z',
    },
  ];
  render(<AwayGames />);
  expect(
    await screen.findByRole('button', { name: 'Open as Robin · Battle 1' }),
  ).toHaveAccessibleDescription(/192.168.1.20.*Dec 24/);
  const later = screen.getByRole('button', {
    name: 'Open as Robin · Battle 2',
  });
  expect(later).toHaveAccessibleDescription(/192.168.1.30.*Dec 25/);
  fireEvent.click(later);
  await waitFor(() => expect(opened).toHaveLength(1));
  expect(posted).toEqual([{ matchId: 'second' }]);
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
    name: 'Open as Blair',
  });
  const enter = screen.getByRole('button', { name: 'Enter Code for Robin' });
  expect(open).toHaveAccessibleDescription(/Dec 25/);
  expect(enter).toHaveAccessibleDescription(/Dec 24/);
  expect(container.querySelector('button.bg-accent')).toBeNull();
  expect(enter).toAppearBefore(
    screen.getByText(/A copy of each battle is kept/),
  );
  expect(screen.queryByRole('textbox', { name: 'Invitation Code' })).toBeNull();
  fireEvent.click(enter);
  const form = screen.getByRole('form', { name: 'Return as Robin' });
  expect(within(form).getByLabelText('Invitation Code')).toHaveFocus();
  expect(
    within(form).getByLabelText('Invitation Code'),
  ).toHaveAccessibleDescription(/Home Network/);
  expect(form).toAppearBefore(
    screen.getByRole('button', { name: 'Open as Blair' }),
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
    name: 'New Invitation',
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
  const code = screen.getByLabelText('Invitation Code');
  fireEvent.change(code, { target: { value: 'ABCD EFGH' } });
  fireEvent.click(screen.getByRole('button', { name: /^Join With Code/ }));
  const retry = await screen.findByRole('button', { name: 'Retry With Code' });
  expect(code).toHaveValue('ABCD EFGH');
  expect(retry.previousElementSibling).toHaveTextContent(
    'Retry when the host confirms.',
  );
  expect(retry).toHaveClass('bg-accent');
  expect(code).toHaveAccessibleDescription(
    /change the code only if the host gives you another/i,
  );
  expect(screen.queryByText(/enter the new invitation code/i)).toBeNull();
  const alternative = screen.getByRole('button', {
    name: 'Open as Blair',
  });
  expect(screen.getByText('Host responded.')).toAppearBefore(alternative);
  expect(alternative).toHaveAccessibleDescription(/Host at.*Host responded/);
  expect(retry).toHaveAccessibleDescription(/retry when the host confirms/i);
  fireEvent.click(retry);
  expect(await screen.findByText('Still a Different Game')).toBeVisible();
  expect(posted).toEqual([
    expect.objectContaining({ returnMatchId: game.matchId }),
    posted[0],
  ]);
  expect(opened).toEqual([]);
  refusal = null;
  fireEvent.click(screen.getByRole('button', { name: 'Open as Blair' }));
  await waitFor(() => expect(opened).toHaveLength(1));
  expect(posted[2]).toEqual({ matchId: 'other' });
});

it('keeps the selected campaign details with its form and names the other saved battle before its action', async () => {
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
  const code = screen.getByLabelText('Invitation Code');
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
    screen.getByRole('button', { name: 'Join With Code' }),
  ).toHaveAccessibleDescription(/code is required/i);
  const saved = screen.getByRole('heading', { name: 'Saved Games' });
  const open = screen.getByRole('button', { name: 'Open as Blair' });
  expect(saved).toAppearBefore(open);
  expect(
    screen.getByRole('heading', { name: 'Battle · Saved as Blair' }),
  ).toAppearBefore(open);
  expect(screen.getByText(/Dec 25/)).toAppearBefore(open);
  expect(open).toHaveAccessibleDescription(/Host responded/);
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
  expect(screen.getByRole('heading', { name: 'New Invitation' })).toBeVisible();
  expect(screen.getByLabelText('Your Name')).toHaveAccessibleDescription(
    /check your name/i,
  );
  expect(screen.getByLabelText('Your Name')).toHaveValue('Dana');
  const join = screen.getByRole('button', { name: 'Join With Code' });
  expect(join).toHaveAccessibleDescription(/address and code are required/i);
  const ask = screen.getByRole('button', { name: 'Ask to Join' });
  expect(ask).toBeDisabled();
  expect(ask).not.toHaveClass('bg-accent');
  expect(ask).toHaveAccessibleDescription(
    /to ask, enter the address and your name/i,
  );
  expect(join).not.toHaveClass('bg-accent');
  const saved = screen.getByRole('heading', { name: 'Saved Games' });
  expect(join).toAppearBefore(saved);
  expect(saved).toAppearBefore(
    screen.getByRole('button', { name: 'Open as Blair' }),
  );
  const robin = screen.getByRole('button', { name: 'Enter Code for Robin' });
  const invitation = screen.getByText(/Ask the host for a new invitation code/);
  expect(invitation).toAppearBefore(robin);
  expect(invitation).toHaveClass('text-amber-400');
  expect(robin).toHaveAccessibleDescription(/Host at.*invitation code/);
  expect(
    within(screen.getByTestId('away-game-match-1')).getByText(/Host at/),
  ).toAppearBefore(robin);
  fireEvent.click(robin);
  expect(screen.getByLabelText('Your Name')).toHaveValue('Robin');
  expect(screen.getByLabelText('Invitation Code')).toHaveFocus();
  expect(posted).toEqual([]);
});

it('keeps joining first when the only saved battle is over', async () => {
  games = [{ ...game, state: 'finished' }];
  const onHasReturn = jest.fn();
  render(<AwayGames onHasReturn={onHasReturn} />);
  const finished = await screen.findByText(/is in your Replay Library/);
  const join = screen.getByRole('button', { name: 'Join With Code' });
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
  expect(screen.getAllByRole('button', { name: /^Open as/ })).toHaveLength(1);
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

it('asks the host for the selected return only, even for an immediately recognized device', async () => {
  games = [{ ...game, matchId: 'chosen', state: 'needs-code' }];
  render(<AwayGames />);
  fireEvent.click(await screen.findByRole('button', { name: 'Enter Code' }));
  const ask = screen.getByRole('button', { name: 'Ask to Join' });
  expect(ask).not.toHaveAccessibleDescription(/code is required/i);
  expect(ask).toHaveAccessibleDescription(/ask to join/i);
  await act(async () => {
    fireEvent.click(ask);
  });
  expect(posted[0]).toMatchObject({ action: 'ask', returnMatchId: 'chosen' });
  expect(await screen.findByText(/different game/)).toBeVisible();
  expect(opened).toEqual([]);
});

it('offers a code-free retry without pointing to a missing action', async () => {
  games = [{ ...game, state: 'needs-code' }];
  refusal = DIFFERENT_GAME;
  const { container, rerender } = render(<AwayGames />);
  fireEvent.click(await screen.findByRole('button', { name: 'Enter Code' }));
  const ask = screen.getByRole('button', { name: 'Ask to Join' });
  fireEvent.click(ask);
  const retry = await screen.findByRole('button', { name: 'Retry as Robin' });
  const byCode = screen.getByRole('button', { name: 'Join With Code' });
  expect(screen.queryByText(/code is required/i)).toBeNull();
  expect(retry).toHaveAccessibleDescription(/without a code/i);
  expect(byCode).not.toHaveAccessibleDescription(/for Join Game/i);
  const primary = () => [...container.querySelectorAll('button.bg-accent')];
  expect(primary()).toEqual([retry]);
  rerender(<AwayGames secondary />);
  expect(primary()).toEqual([]);
  rerender(<AwayGames />);
  fireEvent.click(retry);
  await screen.findByText('Still a Different Game');
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Retry as Robin' }),
  ]);
  expect(posted).toEqual([
    expect.objectContaining({ action: 'ask', returnMatchId: game.matchId }),
    posted[0],
  ]);
  fireEvent.change(screen.getByLabelText('Invitation Code'), {
    target: { value: 'ABCD EFGH' },
  });
  expect(screen.queryByRole('button', { name: 'Join With Code' })).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Retry With Code' }),
  ).toHaveAttribute('type', 'submit');
  const byInvitation = screen.getByRole('group', { name: 'Retry With Code' });
  const submit = within(byInvitation).getByRole('button', {
    name: 'Retry With Code',
  });
  expect(primary()).toEqual([submit]);
  expect(submit).toHaveAccessibleDescription(/retry when the host confirms/i);
  rerender(<AwayGames secondary />);
  expect(primary()).toEqual([]);
});

it('highlights the available saved-seat action only when the hub yields priority', async () => {
  games = [{ ...game, state: 'needs-code' }];
  const { container, rerender } = render(<AwayGames />);
  fireEvent.click(await screen.findByRole('button', { name: 'Enter Code' }));
  const primary = () => [...container.querySelectorAll('button.bg-accent')];
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Join With Code' }),
  ]);
  rerender(<AwayGames secondary />);
  expect(primary()).toEqual([]);
  rerender(<AwayGames />);
  fireEvent.change(screen.getByLabelText('Invitation Code'), {
    target: { value: 'ABCD EFGH' },
  });
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Join With Code' }),
  ]);
  expect(posted).toEqual([]);
});

it('retries a mismatched approval for the chosen seat without requiring a code', async () => {
  jest.useFakeTimers();
  try {
    games = [{ ...game, matchId: 'chosen', state: 'needs-code' }];
    waiting = true;
    const onJoined = jest.fn();
    render(<AwayGames onJoined={onJoined} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Enter Code' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ask to Join' }));
    await screen.findByTestId('away-check-word');
    waiting = false;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    const retry = screen.getByRole('button', { name: 'Retry as Robin' });
    expect(retry).toHaveAccessibleDescription(/different game open/);
    expect(screen.queryByLabelText('Invitation Code')).toBeNull();
    expect(retry).toHaveAccessibleDescription(
      /host has opened the game you chose/,
    );
    await act(async () => {
      fireEvent.click(retry);
    });
    expect(posted).toHaveLength(3);
    expect(posted[2]).toMatchObject({ action: 'ask', returnMatchId: 'chosen' });
    expect(await screen.findByText('Still a Different Game')).toBeVisible();
    expect(onJoined).not.toHaveBeenCalled();
    expect(opened).toEqual([]);
  } finally {
    jest.useRealTimers();
  }
});

function askToJoin(): void {
  const address = screen.getByLabelText('Address');
  fireEvent.change(screen.getByLabelText('Your Name'), {
    target: { value: 'Robin' },
  });
  fireEvent.change(address, { target: { value: '8.8.8.8' } });
  expect(screen.getByRole('button', { name: 'Ask to Join' })).toBeDisabled();
  fireEvent.change(address, { target: { value: '192.168.1.20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ask to Join' }));
}

it('places the request before the separate code route and keeps the browser note last', async () => {
  await act(async () => {
    render(<AwayGames />);
  });
  fireEvent.change(screen.getByLabelText('Address'), {
    target: { value: game.address },
  });
  fireEvent.change(screen.getByLabelText('Your Name'), {
    target: { value: 'Robin' },
  });
  const ask = screen.getByRole('button', { name: 'Ask to Join' });
  const code = screen.getByLabelText('Invitation Code');
  expect(ask).toHaveAccessibleDescription(/without a code/i);
  expect(ask).toAppearBefore(code);
  expect(code).toHaveAccessibleDescription(/without a code/i);
  const join = screen.getByRole('button', { name: 'Join With Code' });
  expect(code).toAppearBefore(join);
  const route = screen.getByRole('group', { name: 'Join With Code' });
  expect(route).toContainElement(code);
  expect(route).toContainElement(join);
  expect(route).not.toContainElement(ask);
  expect(code).toHaveAccessibleName('Invitation Code');
  expect(code).toBeRequired();
  expect(screen.getByText('Invitation Code')).toBeVisible();
  expect(join).toHaveAccessibleDescription(/code is required/i);
  expect(join).toAppearBefore(screen.getByText(/opens in a new tab/));
  expect(posted).toEqual([]);
});

it('highlights the current request when several saved games compete for the same guest', async () => {
  games = [game, { ...game, matchId: 'another' }];
  const { container } = render(<AwayGames />);
  fireEvent.change(screen.getByLabelText('Address'), {
    target: { value: game.address },
  });
  fireEvent.change(screen.getByLabelText('Your Name'), {
    target: { value: 'Robin' },
  });
  await screen.findByRole('list', { name: 'Games You Joined' });
  expect([...container.querySelectorAll('button.bg-accent')]).toEqual([
    screen.getByRole('button', { name: 'Ask to Join' }),
  ]);
});

it('keeps the code route self-contained when requests are unavailable', () => {
  useIdentityStore.setState({ lacksPassword: true });
  render(<AwayGames />);
  fireEvent.change(screen.getByLabelText('Address'), {
    target: { value: game.address },
  });
  fireEvent.change(screen.getByLabelText('Your Name'), {
    target: { value: 'Robin' },
  });
  expect(screen.queryByRole('button', { name: 'Ask to Join' })).toBeNull();
  expect(screen.getByLabelText('Invitation Code')).toHaveAccessibleDescription(
    /address and code.*Home Network/,
  );
  expect(screen.queryByText(/without a code|without asking/i)).toBeNull();
});

it('reports only pending requests and scrolls to the word after the hub reorders', async () => {
  jest.useFakeTimers();
  try {
    waiting = true;
    const onWaitingChange = jest.fn();
    render(<AwayGames onWaitingChange={onWaitingChange} />);
    await act(async () => {
      askToJoin();
      expect(onWaitingChange.mock.calls).toEqual([[false]]);
    });
    const word = screen.getByTestId('away-check-word');
    expect(onWaitingChange.mock.calls).toEqual([[false], [true]]);
    const scroll = jest.fn();
    const panel = word.closest('.scroll-mt-16') as HTMLElement;
    panel.scrollIntoView = scroll;
    act(() => jest.advanceTimersToNextFrame());
    expect(scroll).toHaveBeenCalledWith({ block: 'start' });
    const cancel = screen.getByRole('button', { name: 'Cancel Request' });
    expect(word).toAppearBefore(cancel);
    fireEvent.click(cancel);
    expect(onWaitingChange.mock.calls).toEqual([[false], [true], [false]]);
    expect(screen.queryByLabelText('Invitation Code')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ask to Join' })).toHaveFocus();
    expect(screen.queryByTestId('away-check-word')).toBeNull();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(posted).toEqual([
      { action: 'ask', name: 'Robin', address: '192.168.1.20' },
    ]);
  } finally {
    jest.useRealTimers();
  }
});

it('leads with the word then offers another request when approval is unconfirmed', async () => {
  jest.useFakeTimers();
  try {
    waiting = true;
    render(<AwayGames />);
    askToJoin();
    const word = await screen.findByTestId('away-check-word');
    games = [game];
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    const saved = screen.getByRole('list', { name: 'Games You Joined' });
    expect(word).toAppearBefore(saved);
    expect(word).toHaveClass('block', 'text-page', 'text-accent');
    expect(screen.getByText('Check Word')).toAppearBefore(word);
    expect(word).toHaveTextContent(/^Cedar$/);
    expect(screen.getByRole('status')).toHaveTextContent(
      /Robin.*Cedar.*both screens.*Allow/,
    );
    expect(
      screen.getByRole('button', { name: 'Open as Robin' }),
    ).not.toHaveClass('bg-accent');
    refusal = DEVICE_APPROVAL_UNCONFIRMED;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2000);
    });
    const retry = screen.getByRole('button', { name: 'Ask to Join' });
    expect(
      screen.getByText(
        'We couldn’t confirm approval. Choose Ask to Join again.',
      ),
    ).toAppearBefore(retry);
    // Without a code field, nothing here may speak of what a code opens.
    expect(screen.queryByText(/a code works for/i)).toBeNull();
    expect(retry).toHaveFocus();
    expect(retry).toHaveClass('bg-accent');
    expect(retry).toHaveAccessibleDescription(/couldn’t confirm approval/i);
    expect(screen.queryByLabelText('Invitation Code')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Join With Code' })).toBeNull();
    const other = screen.getByRole('button', {
      name: 'Join a Different Game by Invitation',
    });
    expect(retry).toAppearBefore(other);
    expect(other).toAppearBefore(saved);
    expect(screen.getByLabelText('Your Name')).toHaveValue('Robin');
    expect(screen.getByLabelText('Address')).toHaveValue('192.168.1.20');
    expect(opened).toEqual([]);
    refusal = null;
    fireEvent.click(other);
    expect(screen.getByLabelText('Address')).toHaveValue('');
    expect(screen.getByLabelText('Invitation Code')).toHaveValue('');
    fillAndJoin();
    await waitFor(() => expect(opened).toHaveLength(1));
    expect(posted.slice(-2)).toEqual([
      { address: '192.168.1.20', name: 'Robin', code: 'ABCD EFGH' },
      { matchId: game.matchId },
    ]);
  } finally {
    jest.useRealTimers();
  }
});

it.each(['fresh', 'battle', 'campaign'] as const)(
  'keeps a missed %s request on Ask even after another interruption',
  async (kind) => {
    jest.useFakeTimers();
    try {
      waiting = true;
      if (kind !== 'fresh') games = [{ ...game, kind, state: 'needs-code' }];
      render(<AwayGames />);
      if (kind === 'fresh') askToJoin();
      else {
        fireEvent.click(
          await screen.findByRole('button', { name: 'Enter Code' }),
        );
        fireEvent.click(screen.getByRole('button', { name: 'Ask to Join' }));
      }
      await screen.findByTestId('away-check-word');
      refusal = DEVICE_APPROVAL_UNCONFIRMED;
      await act(async () => {
        await jest.advanceTimersByTimeAsync(2000);
      });
      const retry = screen.getByRole('button', { name: 'Ask to Join' });
      expect(screen.queryByLabelText('Invitation Code')).toBeNull();
      // The link alone says what a separate invitation is for.
      expect(screen.queryByText(/new player|separate invitation/i)).toBeNull();
      const form = retry.closest('form')!;
      fireEvent.submit(form);
      expect(posted).toHaveLength(2);
      refusal = 'The host is not answering.';
      await act(async () => {
        fireEvent.click(retry);
      });
      expect(screen.getByText(refusal)).toBeVisible();
      expect(
        screen.queryByRole('button', { name: 'Join With Code' }),
      ).toBeNull();
      expect(posted[2]).toEqual(posted[0]);
      if (kind !== 'fresh')
        expect(posted[2]).toMatchObject({ returnMatchId: game.matchId });
      refusal = null;
      waiting = false;
      fireEvent.click(retry);
      await waitFor(() => expect(opened).toHaveLength(1));
      expect(posted[3]).toEqual(posted[0]);
      expect(posted[4]).toEqual({ matchId: game.matchId });
    } finally {
      jest.useRealTimers();
    }
  },
);

it('asks again for the same selected game after the pickup window closes', async () => {
  jest.useFakeTimers();
  try {
    games = [{ ...game, state: 'needs-code' }];
    waiting = true;
    render(<AwayGames />);
    fireEvent.click(await screen.findByRole('button', { name: 'Enter Code' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ask to Join' }));
    await screen.findByTestId('away-check-word');
    refusal = DEVICE_APPROVAL_UNCONFIRMED;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2000);
    });
    const retry = screen.getByRole('button', { name: 'Ask to Join' });
    expect(retry).toHaveFocus();
    expect(screen.queryByText(/code is required/i)).toBeNull();
    expect(opened).toEqual([]);
    refusal = null;
    waiting = false;
    fireEvent.click(retry);
    await waitFor(() => expect(opened).toHaveLength(1));
    const request = expect.objectContaining({
      action: 'ask',
      returnMatchId: game.matchId,
    });
    expect(posted).toEqual([
      request,
      { action: 'check', requestId: 'id' },
      request,
      { matchId: game.matchId },
    ]);
  } finally {
    jest.useRealTimers();
  }
});

it('shows the check word until Allowed, then opens the game without a code', async () => {
  jest.useFakeTimers();
  try {
    waiting = true;
    const onJoined = jest.fn();
    render(<AwayGames onJoined={onJoined} />);
    askToJoin();
    expect(await screen.findByTestId('away-check-word')).toHaveTextContent(
      'Cedar',
    );
    expect(onJoined).not.toHaveBeenCalled();
    expect(opened).toEqual([]);
    waiting = false;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(opened).toEqual([URL_OF_GAME]);
    expect(onJoined).toHaveBeenCalledTimes(1);
    expect(posted).toEqual([
      { action: 'ask', name: 'Robin', address: '192.168.1.20' },
      { action: 'check', requestId: 'id' },
      { matchId: 'match-1' },
    ]);
    expect(screen.queryByText('Cedar')).toBeNull();
    const saved = screen.getByRole('button', { name: 'Open as Robin' });
    expect(saved).toHaveClass('bg-accent');
    expect(screen.queryByRole('textbox', { name: 'Address' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ask to Join' })).toBeNull();
    const another = screen.getByRole('button', {
      name: 'Join a Different Game by Invitation',
    });
    expect(saved).toAppearBefore(another);
    fireEvent.click(another);
    expect(screen.getByLabelText('Address')).toHaveFocus();
    expect(screen.getByLabelText('Address')).toHaveValue('');
    expect(screen.getByLabelText('Invitation Code')).toHaveValue('');
    expect(
      screen.getByRole('button', { name: 'Open as Robin' }),
    ).not.toHaveClass('bg-accent');
    expect(posted).toHaveLength(3);
  } finally {
    jest.useRealTimers();
  }
});

it('opens a remembered device immediately and keeps the code option when refused', async () => {
  refusal = 'Ask the host to let you back in.';
  const onJoined = jest.fn();
  render(<AwayGames onJoined={onJoined} />);
  askToJoin();
  expect(await screen.findByText(refusal)).toBeVisible();
  expect(screen.getByLabelText('Invitation Code')).toBeVisible();
  expect(onJoined).not.toHaveBeenCalled();
  refusal = null;
  askToJoin();
  await waitFor(() => expect(opened).toHaveLength(1));
  expect(onJoined).toHaveBeenCalledTimes(1);
  expect(
    await screen.findByRole('button', { name: 'Open as Robin' }),
  ).toHaveClass('bg-accent');
  expect(screen.queryByRole('textbox', { name: 'Address' })).toBeNull();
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
    expect(opened).toEqual([URL_OF_GAME]);
  } finally {
    jest.useRealTimers();
  }
});

it('stops polling after the pickup window and offers a separate invitation', async () => {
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
    expect(screen.getByRole('button', { name: 'Ask to Join' })).toHaveFocus();
    expect(
      screen.getByText(/couldn’t confirm approval.*Ask to Join again\.$/i),
    ).toBeVisible();
    const count = posted.length;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(posted).toHaveLength(count);
    expect(screen.queryByLabelText('Invitation Code')).toBeNull();
    expect(
      screen.getByRole('button', {
        name: 'Join a Different Game by Invitation',
      }),
    ).toBeVisible();
    expect(opened).toEqual([]);
  } finally {
    jest.useRealTimers();
  }
});

it('sends a device password only to start approval, then stops polling on cancel', async () => {
  jest.useFakeTimers();
  try {
    waiting = true;
    useIdentityStore.setState({ asksPassword: true });
    const onJoined = jest.fn();
    render(<AwayGames onJoined={onJoined} />);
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
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Request' }));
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
    expect(onJoined).not.toHaveBeenCalled();
    expect(opened).toEqual([]);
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
    fireEvent.change(screen.getByLabelText('Invitation Code'), {
      target: { value: '12345678' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Join With Code' }));
    await waitFor(() => expect(opened).toHaveLength(1));
    expect(posted[0]).toMatchObject({ name: expected });
    expect(screen.getByLabelText('Your Name')).toHaveValue(expected);
    expect(useIdentityStore.getState().publicIdentity?.displayName).toBe(
      displayName,
    );
  },
);

it('drops the name reminder once the guest has typed a name for a new invitation', async () => {
  useIdentityStore.setState({ suggestedName: 'Dana' });
  games = [game];
  render(<AwayGames />);
  fireEvent.click(
    await screen.findByRole('button', { name: /Join a Different Game/ }),
  );
  expect(screen.getByText('Check your name.')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Your Name'), {
    target: { value: 'Robin' },
  });
  expect(screen.queryByText('Check your name.')).toBeNull();
});

it.each([
  ['this year', new Date().getFullYear(), false],
  ['an earlier year', new Date().getFullYear() - 1, true],
] as const)(
  'dates a single saved battle joined in %s without seconds',
  async (_, year, showsYear) => {
    games = [{ ...game, joinedAt: `${year}-06-15T12:00:07.000Z` }];
    render(<AwayGames />);
    const time = await screen.findByText(/Jun 15/);
    expect(time).toHaveAttribute('datetime', games[0].joinedAt);
    expect(time.textContent?.includes(String(year))).toBe(showsYear);
    expect(time).not.toHaveTextContent(/:\d\d:/);
  },
);

it.each(['other', 'edited'] as const)(
  'says once that battles are copied here when the %s game is saved',
  async (which) => {
    games = [
      { ...game, state: 'needs-code' },
      ...(which === 'other'
        ? [{ ...game, matchId: 'other', displayName: 'Blair' }]
        : []),
    ];
    render(<AwayGames />);
    fireEvent.click(await screen.findByRole('button', { name: /^Enter Code/ }));
    expect(screen.getAllByText(/copy of each battle/i)).toHaveLength(1);
  },
);

it('explains what a code opens while the code field is there', async () => {
  refusal = DEVICE_APPROVAL_UNCONFIRMED;
  render(<AwayGames />);
  askToJoin();
  expect(await screen.findByText(refusal)).toBeVisible();
  expect(screen.getByLabelText('Invitation Code')).toBeVisible();
});

it('adds seconds only to battles joined in the same minute, also in the second warning', async () => {
  const year = new Date().getFullYear();
  const at = (time: string) => `${year}-06-15T12:${time}.000Z`;
  games = [
    { ...game, state: 'needs-code', joinedAt: at('00:09') },
    { ...game, state: 'needs-code', matchId: 'b', joinedAt: at('00:05') },
    { ...game, matchId: 'c', displayName: 'Blair', joinedAt: at('07:30') },
  ];
  refusal = DIFFERENT_GAME;
  render(<AwayGames />);
  const row = async (id: string) =>
    (await screen.findByTestId(`away-game-${id}`)).querySelector('time');
  expect(await row('match-1')).toHaveTextContent(/:00:09/);
  expect(await row('b')).toHaveTextContent(/:00:05/);
  expect(await row('c')).toHaveTextContent(/:07 /);
  fireEvent.click(
    screen.getByRole('button', { name: 'Enter Code for Robin · Battle 1' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Ask to Join' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Retry as Robin' }),
  );
  expect(
    await screen.findByText(/open the battle you joined Jun 15, .*:00:05/),
  ).toBeVisible();
});

describe('the tab of the game', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  // The browser allows a new tab only during the click, and a host needs
  // longer than that to compare the words.
  it.each(['Join With Code', 'Ask to Join', 'Open as Robin'] as const)(
    'is opened by the click on %s, before the host answers',
    async (name) => {
      games = name === 'Open as Robin' ? [game] : [];
      const answer = global.fetch;
      let release = (): void => undefined;
      const slow = new Promise<void>((resolve) => (release = resolve));
      global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') await slow;
        return answer(url, init);
      }) as typeof fetch;
      render(<AwayGames />);
      if (name === 'Open as Robin')
        fireEvent.click(await screen.findByRole('button', { name }));
      else if (name === 'Ask to Join') askToJoin();
      else fillAndJoin();
      expect(tabs).toHaveLength(1);
      expect(tabs[0]!.document.body.textContent).toMatch(/Opening the Game/);
      expect(opened).toEqual([]);
      blockTabs();
      release();
      await waitFor(() => expect(opened).toEqual([URL_OF_GAME]));
      expect(tabs[0]!.closed).toBe(false);
      expect(window.open).toHaveBeenCalledTimes(1);
    },
  );

  it('shows the check word too, and goes to the game after Allow', async () => {
    jest.useFakeTimers();
    try {
      waiting = true;
      render(<AwayGames />);
      askToJoin();
      const word = await screen.findByTestId('away-check-word');
      const [tab] = tabs;
      expect(tab!.document.body.textContent).toContain(word.textContent);
      expect(tab!.document.body.textContent).toMatch(/before they press Allow/);
      blockTabs();
      waiting = false;
      await act(async () => {
        await jest.advanceTimersByTimeAsync(9000);
      });
      expect(opened).toEqual([URL_OF_GAME]);
      expect(window.open).toHaveBeenCalledTimes(1);
      expect(tab!.closed).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    'Cancel Request',
    'a refusal',
    'the time limit',
    'leaving the page',
    'a reload',
  ] as const)('closes again after %s', async (end) => {
    jest.useFakeTimers();
    try {
      waiting = true;
      const { unmount } = render(<AwayGames />);
      askToJoin();
      await screen.findByTestId('away-check-word');
      expect(tabs[0]!.closed).toBe(false);
      if (end === 'Cancel Request')
        fireEvent.click(screen.getByRole('button', { name: end }));
      else if (end === 'leaving the page') unmount();
      // A reload runs no cleanup of the page's components.
      else if (end === 'a reload') fireEvent(window, new Event('pagehide'));
      else if (end === 'the time limit')
        await act(async () => {
          await jest.advanceTimersByTimeAsync(DEVICE_WAIT_MS);
        });
      else {
        refusal = 'The host declined.';
        await act(async () => {
          await jest.advanceTimersByTimeAsync(3000);
        });
      }
      expect(tabs[0]!.closed).toBe(true);
      expect(opened).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each(['the browser blocks it', 'the player closes it'] as const)(
    'leaves one clear button when %s',
    async (reason) => {
      jest.useFakeTimers();
      try {
        games = [{ ...game, matchId: 'other', displayName: 'Lee' }];
        const answer = global.fetch;
        global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
          const reply = await answer(url, init);
          if (games.length === 1 && games[0] === game)
            games = [game, { ...game, matchId: 'other', displayName: 'Lee' }];
          return reply;
        }) as typeof fetch;
        waiting = true;
        if (reason === 'the browser blocks it') blockTabs();
        render(<AwayGames />);
        fireEvent.click(
          await screen.findByRole('button', {
            name: 'Join a Different Game by Invitation',
          }),
        );
        askToJoin();
        await screen.findByTestId('away-check-word');
        tabs[0]?.close();
        waiting = false;
        await act(async () => {
          await jest.advanceTimersByTimeAsync(3000);
        });
        expect(opened).toEqual([]);
        expect(
          screen.getByText(/did not open a tab for the game/),
        ).toBeVisible();
        const open = screen.getByRole('button', { name: 'Open as Robin' });
        expect(
          screen
            .getAllByRole('button')
            .filter((one) => one.classList.contains('bg-accent')),
        ).toEqual([open]);
        jest.mocked(window.open).mockImplementation(() => {
          const tab = blankTab();
          tabs.push(tab);
          return tab as unknown as Window;
        });
        await act(async () => {
          fireEvent.click(open);
        });
        expect(opened).toEqual([URL_OF_GAME]);
        expect(screen.queryByText(/did not open a tab/)).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('closes again after a wrong code', async () => {
    refusal = 'The code is not right.';
    render(<AwayGames />);
    fillAndJoin();
    expect(await screen.findByText(refusal)).toBeVisible();
    expect(tabs[0]!.closed).toBe(true);
    expect(opened).toEqual([]);
  });

  it.each(['Allow', 'Decline'] as const)(
    'is left alone after %s when the player went to another site in it',
    async (answer) => {
      jest.useFakeTimers();
      try {
        waiting = true;
        render(<AwayGames />);
        askToJoin();
        await screen.findByTestId('away-check-word');
        tabs[0]!.elsewhere = true;
        if (answer === 'Allow') waiting = false;
        else refusal = DEVICE_DECLINED;
        await act(async () => {
          await jest.advanceTimersByTimeAsync(3000);
        });
        expect(opened).toEqual([]);
        expect(tabs[0]!.closed).toBe(false);
        if (answer === 'Allow')
          expect(screen.getByText(/did not open a tab/)).toBeVisible();
      } finally {
        jest.useRealTimers();
      }
    },
  );

  // After Forget and a new Allow the first tab still says Join Again.
  it.each(['Ask to Join', 'Join With Code', 'Open as Robin'] as const)(
    'is the one the game already has, also through %s',
    async (route) => {
      games = [game];
      render(<AwayGames />);
      const open = await screen.findByRole('button', { name: 'Open as Robin' });
      fireEvent.click(open);
      await waitFor(() => expect(opened).toHaveLength(1));
      if (route === 'Open as Robin') fireEvent.click(open);
      else {
        fireEvent.click(
          screen.getByRole('button', {
            name: 'Join a Different Game by Invitation',
          }),
        );
        if (route === 'Ask to Join') askToJoin();
        else fillAndJoin();
      }
      expect(
        await screen.findByText(/already open in another tab/),
      ).toBeVisible();
      expect(tabs[0]!.asked).toEqual([
        [
          { type: 'mekstation:open-game', url: URL_OF_GAME },
          'http://192.168.1.20:3816',
        ],
      ]);
      // A message names its sender, so this page must not send it itself.
      expect(tabs[0]!.askedBy).toEqual([tabs[1]]);
      expect(tabs.map((tab) => tab.closed)).toEqual([false, true]);
      expect(opened).toHaveLength(1);
      tabs[0]!.close();
      fireEvent.click(screen.getByRole('button', { name: 'Open as Robin' }));
      await waitFor(() => expect(opened).toHaveLength(2));
    },
  );

  /** Nobody answers in the first tab. Nothing is decided early in the wait. */
  async function passAnswerTime(): Promise<void> {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(tabs[0]!.asked).toHaveLength(1);
    expect(tabs[1]!.closed).toBe(false);
    expect(opened).toHaveLength(1);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2000);
    });
  }

  it('is a new one when the first no longer shows the game', async () => {
    jest.useFakeTimers();
    games = [game];
    render(<AwayGames />);
    const open = await screen.findByRole('button', { name: 'Open as Robin' });
    fireEvent.click(open);
    await waitFor(() => expect(opened).toHaveLength(1));
    tabs[0]!.answers = false;
    const later = performance.now() + 60_000;
    const clock = jest.spyOn(performance, 'now').mockReturnValue(later);
    // Setting the computer's clock back does not make the tab a new one.
    const wall = jest.spyOn(Date, 'now').mockReturnValue(0);
    try {
      fireEvent.click(open);
      await passAnswerTime();
      expect(opened).toHaveLength(2);
    } finally {
      clock.mockRestore();
      wall.mockRestore();
    }
    expect(tabs.map((tab) => tab.closed)).toEqual([false, false]);
    expect(screen.queryByText(/was already open/)).toBeNull();
  });

  it('is still the only one after a second press while the game loads', async () => {
    jest.useFakeTimers();
    games = [game];
    render(<AwayGames />);
    const open = await screen.findByRole('button', { name: 'Open as Robin' });
    fireEvent.click(open);
    await waitFor(() => expect(opened).toHaveLength(1));
    tabs[0]!.answers = false;
    fireEvent.click(open);
    await passAnswerTime();
    expect(screen.getByText(/was already open/)).toBeVisible();
    expect(tabs.map((tab) => tab.closed)).toEqual([false, true]);
    expect(opened).toHaveLength(1);
  });

  it('is a new one when the player closes the first during the question', async () => {
    jest.useFakeTimers();
    games = [game];
    render(<AwayGames />);
    const open = await screen.findByRole('button', { name: 'Open as Robin' });
    fireEvent.click(open);
    await waitFor(() => expect(opened).toHaveLength(1));
    tabs[0]!.answers = false;
    fireEvent.click(open);
    await waitFor(() => expect(tabs[0]!.asked).toHaveLength(1));
    tabs[0]!.close();
    await passAnswerTime();
    expect(opened).toHaveLength(2);
    expect(tabs[1]!.closed).toBe(false);
    expect(screen.queryByText(/was already open/)).toBeNull();
  });

  it('closes the tab that asked, even when the game page moved it', async () => {
    games = [game];
    render(<AwayGames />);
    const open = await screen.findByRole('button', { name: 'Open as Robin' });
    fireEvent.click(open);
    await waitFor(() => expect(opened).toHaveLength(1));
    const answer = tabs[0]!.postMessage;
    tabs[0]!.postMessage = (...message) => {
      tabs[1]!.elsewhere = true;
      answer(...message);
    };
    fireEvent.click(open);
    expect(await screen.findByText(/was already open/)).toBeVisible();
    expect(tabs[1]!.closed).toBe(true);
  });

  it.each([
    'the browser blocks the tab',
    'a policy forbids its script',
  ] as const)('gets no message when %s', async (reason) => {
    games = [game];
    render(<AwayGames />);
    const open = await screen.findByRole('button', { name: 'Open as Robin' });
    fireEvent.click(open);
    await waitFor(() => expect(opened).toHaveLength(1));
    if (reason === 'the browser blocks the tab') blockTabs();
    fireEvent.click(open);
    if (reason === 'the browser blocks the tab')
      expect(await screen.findByText(/did not open a tab/)).toBeVisible();
    else {
      tabs[1]!.scripts = false;
      await waitFor(() => expect(opened).toHaveLength(2));
    }
    expect(tabs[0]!.asked).toEqual([]);
  });

  it('leaves the desktop app to open the game in the browser', async () => {
    // Its own blank window is for printing and cannot go to another address.
    window.electronAPI = {} as typeof window.electronAPI;
    const system = jest.fn(() => null);
    window.open = system;
    try {
      games = [game];
      render(<AwayGames />);
      fireEvent.click(
        await screen.findByRole('button', { name: 'Open as Robin' }),
      );
      await waitFor(() =>
        expect(system).toHaveBeenCalledWith(URL_OF_GAME, '_blank', 'noopener'),
      );
      expect(system).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/did not open a tab/)).toBeNull();
    } finally {
      delete window.electronAPI;
    }
  });
});

it('says that the host declined, and lets the guest ask again', async () => {
  jest.useFakeTimers();
  try {
    games = [game];
    waiting = true;
    render(<AwayGames />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Join a Different Game by Invitation',
      }),
    );
    askToJoin();
    await screen.findByTestId('away-check-word');
    refusal = DEVICE_DECLINED;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2000);
    });
    expect(
      screen.getByText(
        'The host declined. Speak to them before you ask again.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Ask Again' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Ask to Join' })).toHaveFocus();
  } finally {
    jest.useRealTimers();
  }
});
