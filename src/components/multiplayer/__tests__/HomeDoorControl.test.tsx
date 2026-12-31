import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { HOME_DOOR_LINGER_MINUTES } from '@/lib/multiplayer/homeDoorStatus';

import { HomeDoorControl, HomeDoorPanel } from '../HomeDoorControl';
import { HomeNetworkSelect } from '../HomeNetworkSelect';
import { MatchPauseOverlay } from '../NetworkedGameSurface.overlays';

const addresses = [
  { name: 'eno1', address: '192.168.1.20' },
  { name: 'wlan0', address: '192.168.2.20' },
];
const openState = {
  addresses,
  status: {
    open: true,
    url: 'http://192.168.1.20:3816',
    code: 'ABCDEFGH',
    matchId: 'match-1',
    guests: [{ displayName: 'Robin', playerId: 'pid_robin', connected: true }],
    designs: [],
  },
};
let current: unknown;
const fetchMock = jest.fn(async (_url: string, init?: RequestInit) => {
  if (init?.method === 'POST') current = openState;
  if (init?.method === 'DELETE')
    current = { addresses, status: { open: false } };
  return { ok: true, json: async () => current };
});

beforeEach(() => {
  current = { addresses, status: { open: false } };
  fetchMock.mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
});

const control = (
  props: {
    host?: string;
    status?: string;
    friendAway?: boolean;
    waiting?: boolean;
    firstHost?: string;
    full?: boolean;
    marked?: readonly string[];
  } = {},
) => (
  <HomeDoorControl
    matchId="match-1"
    auth={{ wireToken: 'wire', token: { playerId: 'pid_host' } }}
    friendAway={props.friendAway}
    waiting={props.waiting}
    session={{
      lobbyState: {
        away: props.marked && { marked: props.marked },
        hostPlayerId: props.host ?? 'pid_host',
        status: props.status ?? 'lobby',
        firstHostPlayerId: props.firstHost,
        seats: [
          {
            kind: 'human',
            occupant: { playerId: 'pid_robin', displayName: 'Robin' },
          },
          {
            kind: 'human',
            occupant: props.full
              ? { playerId: 'pid_host', displayName: 'Host' }
              : null,
          },
        ],
      },
    }}
  />
);

const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

/**
 * Renders on a fake clock and changes the server's answer after the first
 * request. `before` must hold until the poll is due at two seconds, `after`
 * once it has run. Unmounts before the real clock returns.
 */
async function acrossOnePoll(
  door: React.ReactElement,
  before: () => void,
  change: () => void,
  after: () => void,
) {
  jest.useFakeTimers();
  try {
    render(door);
    await advance(0);
    before();
    change();
    await advance(1999);
    before();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    after();
  } finally {
    cleanup();
    jest.useRealTimers();
  }
}

it('draws nothing for a player who is not the host', () => {
  const { container } = render(control({ host: 'pid_other' }));
  expect(container).toBeEmptyDOMElement();
  expect(fetchMock).not.toHaveBeenCalled();
});

describe('in a battle somebody else has become the host of', () => {
  afterEach(() => {
    document.cookie = 'mekstation_door=; max-age=0';
  });
  const battle = (firstHost?: string, host = 'pid_other') =>
    control({ host, firstHost, status: 'active', friendAway: true });

  it('stays with whoever hosted first', async () => {
    render(battle('pid_host'));
    fireEvent.click(await screen.findByText('Help Friends Rejoin'));
    expect(
      await screen.findByRole('button', { name: 'Let Friends Back In' }),
    ).toBeVisible();
  });

  it('is not shown to anybody else at this computer', () => {
    for (const firstHost of ['pid_third', undefined]) {
      const { container } = render(battle(firstHost));
      expect(container).toBeEmptyDOMElement();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is never shown to a friend from the home network, host or not', () => {
    document.cookie = 'mekstation_door=1';
    for (const host of ['pid_other', 'pid_host']) {
      const { container } = render(battle('pid_host', host));
      expect(container).toBeEmptyDOMElement();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

it('leaves no gap for the choice of network when there is only one', () => {
  render(
    <HomeNetworkSelect
      addresses={addresses.slice(0, 1)}
      picked=""
      onPick={jest.fn()}
      inRow
    />,
  );
  expect(document.body.firstElementChild).toBeEmptyDOMElement();
});

it('names each network by its kind first', () => {
  render(
    <HomeNetworkSelect
      addresses={['wlp195s0', 'Wi-Fi 2', 'eno1', 'Ethernet', 'wg0'].map(
        (name, index) => ({ name, address: `192.168.${index}.2` }),
      )}
      picked=""
      onPick={jest.fn()}
    />,
  );
  expect(
    screen.getAllByRole('option').map((option) => option.textContent),
  ).toEqual([
    'Choose Your Home Network',
    'Wi-Fi (192.168.0.2)',
    'Wi-Fi (192.168.1.2)',
    'Cable (192.168.2.2)',
    'Cable (192.168.3.2)',
    'Other Network (wg0, 192.168.4.2)',
  ]);
});

it('folds optional sharing when seats are full and keeps a live code visible', async () => {
  render(control({ full: true }));
  const toggle = await screen.findByText('Home Network');
  expect(toggle.tagName).toBe('SUMMARY');
  expect(screen.getByText('Let a Friend Join')).not.toBeVisible();
  const panel = screen.getByTestId('home-door-control');
  panel.scrollIntoView = jest.fn();
  fireEvent.click(toggle);
  await waitFor(() =>
    expect(panel.scrollIntoView).toHaveBeenCalledWith({ block: 'center' }),
  );
  expect(screen.getByText('Let a Friend Join')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Network'), {
    target: { value: addresses[0]!.address },
  });
  fireEvent.click(screen.getByText('Let a Friend Join'));
  expect(await screen.findByText('ABCD EFGH')).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Turn Off Network' }),
  ).toBeVisible();
});

it('explains when there is no network address', async () => {
  current = { addresses: [], status: { open: false } };
  render(control());
  expect(
    await screen.findByRole('button', { name: 'Let a Friend Join' }),
  ).toHaveAccessibleDescription('This computer has no home network address.');
});

it('asks which network when there are several, then shows the code', async () => {
  render(control());
  const start = await screen.findByRole('button', {
    name: 'Let a Friend Join',
  });
  expect(screen.getByRole('combobox', { name: 'Network' })).toHaveDisplayValue(
    'Choose Network',
  );
  expect(start).toBeDisabled();
  expect(start).toHaveAccessibleDescription(
    'Choose a home network to get a new code.',
  );
  expect(screen.getByText(/Only people on your home network/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('Network'), {
    target: { value: '192.168.1.20' },
  });
  fireEvent.click(start);
  expect(await screen.findByText('ABCD EFGH')).toBeInTheDocument();
  expect(screen.getByText('http://192.168.1.20:3816')).toBeInTheDocument();
  expect(screen.getByText(/Robin \(connected\)/)).toBeInTheDocument();
  expect(screen.getByRole('img', { name: /Picture code/ })).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/multiplayer/home-door',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer wire' }),
      body: JSON.stringify({ address: '192.168.1.20', matchId: 'match-1' }),
    }),
  );
  const stop = screen.getByRole('button', { name: 'Turn Off Network' });
  expect(stop).not.toHaveClass('text-danger');
  fireEvent.click(stop);
  await waitFor(() =>
    expect(screen.queryByText('ABCD EFGH')).not.toBeInTheDocument(),
  );
});

it.each(['active', 'completed'] as const)(
  'in a battle that is %s draws only while the door is open',
  async (status) => {
    const { container } = render(control({ status }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  },
);

it('during the battle keeps to the code and Turn Off', async () => {
  current = openState;
  const { rerender } = render(control({ status: 'active' }));
  expect(await screen.findByText('ABCD EFGH')).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Turn Off Network' }),
  ).toBeEnabled();
  expect(screen.getByRole('heading', { name: 'Home Network' })).toBeVisible();
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  const guest = screen.getByText('Robin (connected)');
  expect(guest).toBeVisible();
  expect(guest).toAppearBefore(screen.getByText(openState.status.url));
  expect(screen.getByText('Invitation Code').parentElement).toHaveTextContent(
    'ABCD EFGH',
  );
  expect(
    screen.getByRole('button', { name: 'Turn Off Network' }),
  ).toHaveAccessibleDescription(/home network/i);
  // An open connection needs no second invitation action.
  rerender(control({ status: 'active', friendAway: true }));
  expect(screen.getByText('Open')).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Let Friends Back In' }),
  ).toBeNull();
});

it.each([
  { position: 'below', bottom: 530, expectedScroll: 140 },
  { position: 'at', bottom: 586, expectedScroll: 60 },
  { position: 'above', bottom: 650, expectedScroll: 60 },
])(
  'opens the invitation with the code $position the bottom of Match Details',
  async ({ bottom, expectedScroll }) => {
    const url = 'http://192.168.200.254:65535';
    current = { addresses, status: { ...openState.status, url, port: 65535 } };
    render(
      <div data-battle-panel="details">
        <div data-battle-scroll="">{control({ status: 'active' })}</div>
      </div>,
    );
    const share = await screen.findByText('Invitation for Other Devices');
    const body = share.closest<HTMLElement>('[data-battle-scroll]')!;
    const block = screen
      .getByText('Address')
      .closest('[data-home-invitation]')!;
    expect(block).toContainElement(screen.getByText(url));
    expect(block).toContainElement(screen.getByText('ABCD EFGH'));
    jest
      .spyOn(body, 'getBoundingClientRect')
      .mockReturnValue({ top: 442, bottom } as DOMRect);
    jest
      .spyOn(block, 'getBoundingClientRect')
      .mockReturnValue({ top: 522, bottom: 586 } as DOMRect);
    const toggled = jest.fn();
    share.closest('details')!.addEventListener('toggle', toggled);
    body.scrollTop = 60;
    fireEvent.click(share);
    await waitFor(() => expect(toggled).toHaveBeenCalledTimes(1));
    expect(body.scrollTop).toBe(expectedScroll);
    fireEvent.click(share);
    await waitFor(() => expect(toggled).toHaveBeenCalledTimes(2));
    expect(body.scrollTop).toBe(expectedScroll);
  },
);

it('gives the invitation a separate row above the disconnect control', async () => {
  current = openState;
  const { rerender } = render(control({ status: 'active' }));
  const share = await screen.findByText('Invitation for Other Devices');
  const details = share.closest('details')!;
  const stop = screen.getByRole('button', { name: 'Turn Off Network' });
  expect(details).toAppearBefore(stop);
  expect(details).not.toContainElement(stop);
  expect(stop.closest('[data-battle-row]')).toHaveTextContent(
    'Disconnects home network guests.',
  );
  fireEvent.click(share);
  rerender(control({ status: 'active' }));
  expect(details).toHaveAttribute('open');
  expect(screen.getByText(openState.status.url)).toBeVisible();
  expect(stop).toBeVisible();
  expect(stop).toHaveAccessibleDescription(/disconnects home network guests/i);
});

it.each([true, false])(
  'separates the invitation from guest status and explains Turn Off (waiting: %s)',
  async (waiting) => {
    current = {
      addresses,
      status: {
        ...openState.status,
        guests: waiting ? [] : openState.status.guests,
      },
    };
    render(control({ status: 'active', waiting, friendAway: waiting }));
    const panel = await screen.findByTestId('home-door-control');
    expect(panel).not.toHaveTextContent(/local room code/i);
    const share = screen.getByText('Invitation for Other Devices');
    expect(share.tagName).toBe('SUMMARY');
    const guidance = screen.getByText(/same browser/i);
    if (waiting) expect(guidance).toBeVisible();
    else expect(guidance).not.toBeVisible();
    expect(screen.getByText(openState.status.url)).not.toBeVisible();
    expect(screen.getByText('ABCD EFGH')).not.toBeVisible();
    expect(screen.getByText('Open')).toBeVisible();
    expect(screen.getByText('Address').parentElement).toHaveTextContent(
      openState.status.url,
    );
    expect(screen.getByText('Invitation Code').parentElement).toHaveTextContent(
      'ABCD EFGH',
    );
    if (waiting) expect(panel).not.toHaveTextContent('Nobody has joined yet.');
    else expect(screen.getByText('Robin (connected)')).toBeVisible();
    const stop = screen.getByRole('button', { name: 'Turn Off Network' });
    expect(stop).toHaveAttribute('data-battle-action', 'danger');
    expect(stop).toHaveAccessibleDescription(
      /disconnects home network guests/i,
    );
    expect(screen.getByText(/disconnects home network guests/i)).toBeVisible();
    expect(stop).toBeVisible();
    fireEvent.click(share);
    expect(guidance).toBeVisible();
    expect(
      screen.getByText(/share the address and code only if asked/i),
    ).toBeVisible();
    expect(screen.getByText(openState.status.url)).toBeVisible();
    expect(screen.getByText('ABCD EFGH')).toBeVisible();
    fireEvent.click(share);
    expect(screen.getByText('ABCD EFGH')).not.toBeVisible();
    expect(stop).toBeVisible();
    fireEvent.click(stop);
    await waitFor(() =>
      expect(screen.queryByText(openState.status.url)).toBeNull(),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/multiplayer/home-door',
      expect.objectContaining({ method: 'DELETE' }),
    );
  },
);

it('puts the address and code before the advice and copies both together', async () => {
  current = openState;
  render(control({ status: 'active' }));
  fireEvent.click(await screen.findByText('Invitation for Other Devices'));
  const copy = screen.getByRole('button', { name: 'Copy Invitation' });
  expect(screen.getByText(openState.status.url)).toAppearBefore(copy);
  expect(screen.getByText('ABCD EFGH')).toAppearBefore(copy);
  expect(copy).toAppearBefore(screen.getByText(/share the address/i));
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = jest.fn(async () => undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  try {
    fireEvent.click(copy);
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible();
    expect(writeText).toHaveBeenCalledWith(
      openState.status.url + '\n' + openState.status.code,
    );
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});

describe('the lobby invitation', () => {
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const install = (writeText: () => Promise<undefined>) =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
  afterEach(() => {
    if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
    else Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('says what the friend does and sets the address and a larger code below their labels', async () => {
    current = openState;
    render(control());
    const code = await screen.findByText('ABCD EFGH');
    const address = screen.getByText(openState.status.url);
    expect(
      screen.getByText(
        /scan the picture code, or open the address and enter the code/,
      ),
    ).toAppearBefore(address);
    for (const [value, label] of [
      [address, 'Address'],
      [code, 'Invitation Code'],
    ] as const) {
      expect(value).toHaveClass('block', 'select-all');
      expect(screen.getByText(label)).toContainElement(value);
    }
    expect(code).toHaveClass('text-section');
    expect(address).not.toHaveClass('text-section');
  });

  it('copies the address and code already shown and asks the server for no new code', async () => {
    current = openState;
    const writeText = jest.fn(async () => undefined);
    install(writeText);
    render(control());
    fireEvent.click(
      await screen.findByRole('button', { name: 'Copy Invitation' }),
    );
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(
      openState.status.url + '\n' + openState.status.code,
    );
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method),
    ).toHaveLength(0);
  });

  it('selects the address and code where the browser lets no page copy', async () => {
    current = openState;
    install(async () => {
      throw new Error('denied');
    });
    render(control());
    const copy = await screen.findByRole('button', { name: 'Copy Invitation' });
    expect(screen.queryByText(/Copy by hand/)).toBeNull();
    fireEvent.click(copy);
    expect(await screen.findByText('Selected. Copy by hand.')).toHaveAttribute(
      'role',
      'status',
    );
    const selected = window.getSelection()!;
    expect(selected.containsNode(screen.getByText('ABCD EFGH'), true)).toBe(
      true,
    );
    expect(
      selected.containsNode(screen.getByText(openState.status.url), true),
    ).toBe(true);
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull();
  });
});

it('keeps the lobby guests beside Turn Off with the invitation open', async () => {
  current = openState;
  render(control({ full: true }));
  const invitation = await screen.findByRole('group', {
    name: 'Lobby Invitation',
  });
  const controls = within(invitation).getByRole('group', {
    name: 'Network Controls',
  });
  const stop = within(controls).getByRole('button', {
    name: 'Turn Off Network',
  });
  const guests = within(controls).getByText('Robin (connected)');
  expect(stop).toAppearBefore(guests);
  // A long list wraps to its own row instead of being cut off.
  expect(controls).toHaveClass('flex-wrap');
  expect(guests).not.toHaveClass('truncate');
  expect(guests).toBeVisible();
  expect(within(invitation).getByRole('img')).toBeVisible();
  expect(screen.getByText('ABCD EFGH')).toBeVisible();
});

it('does not tell the host to invite friends after the battle ends', async () => {
  current = openState;
  render(control({ status: 'completed' }));
  const panel = await screen.findByTestId('home-door-control');
  expect(panel).not.toHaveTextContent(/share the address and code/i);
});

it('calls only a player of the battle away, not somebody without a seat', async () => {
  const guests = [
    { displayName: 'Robin', playerId: 'pid_robin', connected: false },
    { displayName: 'Eve', playerId: 'pid_eve', connected: false },
  ];
  current = { addresses, status: { ...openState.status, guests } };
  const { unmount } = render(control());
  expect(await screen.findByText('Robin is away. Eve is away.')).toBeVisible();
  unmount();
  render(control({ status: 'active' }));
  expect(
    await screen.findByText('Robin is away. Eve (not in this battle)'),
  ).toBeVisible();
});

it('offers this game while the connection is open for another one', async () => {
  current = {
    ...openState,
    addresses: addresses.slice(0, 1),
    status: { ...openState.status, matchId: 'match-2' },
  };
  render(control());
  const start = await screen.findByRole('button', {
    name: 'Let a Friend Join',
  });
  expect(screen.getByText(/still open for another game/)).toBeVisible();
  expect(screen.queryByText('ABCD EFGH')).not.toBeInTheDocument();
  fireEvent.click(start);
  expect(await screen.findByText('ABCD EFGH')).toBeInTheDocument();
});

it('during the battle lets friends back in only while a player is away', async () => {
  // Open for another game: this battle's friends still need a way in.
  current = {
    ...openState,
    status: { ...openState.status, matchId: 'match-2' },
  };
  const { container, rerender } = render(control({ status: 'active' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
  rerender(control({ status: 'completed', friendAway: true }));
  expect(container).toBeEmptyDOMElement();

  rerender(control({ status: 'active', friendAway: true }));
  const toggle = screen.getByText('Help Friends Rejoin');
  expect(toggle.tagName).toBe('SUMMARY');
  expect(screen.getByTitle('Let Friends Back In')).not.toBeVisible();
  fireEvent.click(toggle);
  expect(screen.getByText(/still open for another game/)).toBeVisible();
  const start = screen.getByRole('button', { name: 'Let Friends Back In' });
  expect(screen.getByRole('combobox', { name: 'Network' })).toHaveDisplayValue(
    'Choose Network',
  );
  expect(start).toBeDisabled();
  expect(start).toHaveAccessibleDescription(
    'Choose a home network to get a new code.',
  );
  fireEvent.change(screen.getByLabelText('Network'), {
    target: { value: '192.168.1.20' },
  });
  expect(start).toBeEnabled();
  expect(start).not.toHaveAttribute('aria-describedby');
  fireEvent.click(start);
  expect(await screen.findByText('ABCD EFGH')).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Turn Off Network' }),
  ).toBeEnabled();
});

describe('while the board waits for a friend', () => {
  const waiting = () =>
    control({ status: 'active', friendAway: true, waiting: true });

  it('announces a folded network failure and reveals the explanation on demand', async () => {
    const failure = 'The home network stopped responding.';
    current = { addresses, status: { open: false, closedBecause: failure } };
    render(
      <MatchPauseOverlay
        info={{
          pendingSlots: ['Bravo'],
          reason: 'peer-pending',
          graceRemainingMs: 0,
          pendingExpiresAtMs: null,
        }}
        rejoin={waiting()}
      />,
    );
    const toggle = screen.getByRole('button', { name: 'Pause Options' });
    const cue = await screen.findByText('Network error');
    expect(cue).toBeVisible();
    expect(cue.closest('[role=status]')).toBeInTheDocument();
    expect(toggle).toHaveAccessibleDescription('Network error');
    expect(screen.getByText(failure)).not.toBeVisible();
    fireEvent.click(toggle);
    expect(screen.getByRole('alert')).toHaveTextContent(failure);
    expect(screen.queryByText('Network error')).toBeNull();
  });

  it('names the missing player before recovery and keeps recovery before concession', async () => {
    current = { addresses: [addresses[0]], status: { open: false } };
    render(
      <MatchPauseOverlay
        info={{
          pendingSlots: ['Bravo'],
          reason: 'peer-pending',
          graceRemainingMs: 0,
          pendingExpiresAtMs: null,
        }}
        rejoin={waiting()}
        matchOptions={<button>Concede</button>}
      />,
    );
    expect(await screen.findByText('Home Network Closed')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Let Friends Back In' }),
    ).toBeNull();
    expect(screen.getByText('Network Help')).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Pause Options' }));
    const start = await screen.findByRole('button', {
      name: 'Let Friends Back In',
    });
    const wait = screen.getByText(/Waiting for/);
    expect(start).toHaveAttribute('data-battle-action', 'primary');
    expect(start).toAppearBefore(screen.getByText('Network Help'));
    expect(wait).toAppearBefore(start);
    expect(start).toAppearBefore(
      screen.getByRole('button', { name: 'Concede' }),
    );
    fireEvent.click(start);
    const sharing = await screen.findByText('Invitation for Other Devices');
    expect(wait).toAppearBefore(sharing);
    expect(
      screen.getByRole('button', { name: 'Turn Off Network' }),
    ).not.toHaveClass('bg-accent');
    expect(screen.getAllByTestId('home-door-control')).toHaveLength(1);
  });

  it('only switches the pause to compact recovery rows after scrolling down', async () => {
    render(
      <MatchPauseOverlay
        info={{
          pendingSlots: ['Bravo'],
          reason: 'peer-pending',
          graceRemainingMs: 0,
          pendingExpiresAtMs: null,
        }}
        rejoin={waiting()}
      />,
    );
    const door = await screen.findByTestId('home-door-control');
    fireEvent.click(screen.getByRole('button', { name: 'Pause Options' }));
    const body = door.closest('[data-battle-scroll]')!;
    const rim = body.previousElementSibling!;
    Object.defineProperties(body, {
      clientHeight: { value: 131 },
      scrollHeight: { value: 360 },
    });
    expect(rim).not.toHaveAttribute('data-scrolled');
    fireEvent.scroll(body, { target: { scrollTop: 90 } });
    expect(rim).toHaveAttribute('data-scrolled');
    expect(door).toHaveAttribute('data-network-recovery');
    fireEvent.scroll(body, { target: { scrollTop: 0 } });
    expect(rim).not.toHaveAttribute('data-scrolled');
  });

  it('keeps the shared network and new code instructions with the selected address', async () => {
    render(waiting());
    await screen.findByRole('heading', { name: 'Help Friends Rejoin' });
    const start = screen.getByRole('button', { name: 'Let Friends Back In' });
    expect(start).toBeVisible();
    expect(start).toBeDisabled();
    expect(start).toHaveAccessibleDescription(/network.*friends.*new code/i);
    expect(screen.getByText('Home Network Closed')).toBeVisible();
    expect(start.closest('details')).toBeNull();
    expect(screen.getByText(/reopen .*network/i)).toAppearBefore(start);
    expect(
      screen.getByText('Choose the network your friends use.'),
    ).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: 'Network' }), {
      target: { value: addresses[1]!.address },
    });
    expect(start).toBeEnabled();
    expect(start).toHaveAttribute('data-battle-action', 'primary');
    expect(start).toHaveAccessibleDescription(/friends.*network.*new code/i);
    const help = screen.getByText('Network Help');
    const instructions = screen.getByText(
      /friends rejoin in the same browser/i,
    );
    expect(instructions).not.toBeVisible();
    fireEvent.click(help);
    expect(instructions).toBeVisible();
    fireEvent.click(help);
    expect(instructions).not.toBeVisible();
    expect(start).toBeVisible();
    expect(screen.getByLabelText('Network')).toHaveValue(addresses[1]!.address);
    fireEvent.click(start);
    fireEvent.click(await screen.findByText('Invitation for Other Devices'));
    expect(screen.getByText('ABCD EFGH')).toBeVisible();
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST'),
    ).toEqual([
      [
        '/api/multiplayer/home-door',
        expect.objectContaining({
          body: JSON.stringify({
            address: addresses[1]!.address,
            matchId: 'match-1',
          }),
        }),
      ],
    ]);
    expect(screen.queryByTitle('Let Friends Back In')).toBeNull();
    expect(screen.queryByText('Home Network Closed')).toBeNull();
    expect(screen.getByText(/share.*only if.*asked/i)).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Turn Off Network' }),
    ).toBeVisible();
  });

  it('identifies the only available address before reopening it', async () => {
    current = { addresses: addresses.slice(0, 1), status: { open: false } };
    render(waiting());
    const start = await screen.findByRole('button', {
      name: 'Let Friends Back In',
    });
    expect(start).toBeEnabled();
    expect(start).toHaveAccessibleDescription(/new code/);
    const address = screen.getByText('Network Address');
    expect(address).toHaveTextContent(addresses[0]!.address);
    expect(start.closest('[data-battle-row]')).toContainElement(address);
    expect(screen.getByText(/192.168.1.20/)).toBeVisible();
    expect(start.closest('details')).toBeNull();
    expect(screen.getByText(/reopen .*network/i)).toAppearBefore(start);
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('warns that reopening will close the other game’s connection before the host acts', async () => {
    current = {
      addresses: addresses.slice(0, 1),
      status: { ...openState.status, matchId: 'match-2' },
    };
    render(waiting());
    const start = await screen.findByRole('button', {
      name: 'Let Friends Back In',
    });
    expect(screen.getByText('Closed for This Game')).toBeVisible();
    expect(screen.queryByText('Home Network Closed')).toBeNull();
    const warning = screen.getByText(/still open for another game/i);
    expect(warning).toBeVisible();
    expect(warning).toAppearBefore(start);
    expect(start).toHaveAccessibleDescription(/closes it there.*new code/i);
    expect(screen.queryByText(openState.status.url)).toBeNull();
  });

  it('keeps the other game warning and the network choice together until a network is picked', async () => {
    current = {
      addresses,
      status: { ...openState.status, matchId: 'match-2' },
    };
    render(waiting());
    const start = await screen.findByRole('button', {
      name: 'Let Friends Back In',
    });
    expect(start).toBeDisabled();
    expect(start).toHaveAccessibleDescription(
      /closes it there.*choose the network.*new code/i,
    );
    fireEvent.change(screen.getByLabelText('Network'), {
      target: { value: addresses[1]!.address },
    });
    expect(start).toBeEnabled();
    expect(start).toHaveAccessibleDescription(
      /closes it there.*check that your friends.*new code/i,
    );
  });

  it('explains a missing address without offering a code', async () => {
    current = { addresses: [], status: { open: false } };
    render(waiting());
    const start = await screen.findByRole('button', {
      name: 'Let Friends Back In',
    });
    expect(start).toBeDisabled();
    expect(start).toHaveAccessibleDescription(
      'This computer has no home network address.',
    );
    expect(screen.queryByText(/new code/i)).toBeNull();
  });
});

it('during the battle says why the door closed itself', async () => {
  current = {
    addresses,
    status: { open: false, closedBecause: 'Too many wrong codes were tried.' },
  };
  render(control({ status: 'active' }));
  expect(
    await screen.findByText('Too many wrong codes were tried.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('while only designs are shared still offers to let a friend join', async () => {
  const designs = [{ unitId: 'a', version: 1, name: 'Archer', url: 'x' }];
  current = {
    addresses,
    status: {
      ...openState.status,
      matchId: '',
      code: '',
      guests: [],
      designs,
    },
  };
  await acrossOnePoll(
    control(),
    () => {
      expect(
        screen.getByRole('button', { name: 'Let a Friend Join' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Turn Off/ })).toBeNull();
    },
    () => {
      current = { addresses, status: { ...openState.status, designs } };
    },
    () =>
      expect(
        screen.getByText('Turning off also ends the link to 1 shared design.'),
      ).toBeInTheDocument(),
  );
});

it('tells the host when the connection closes with Close Guest Access beside it', async () => {
  current = openState;
  render(control({ status: 'completed' }));
  const stop = await screen.findByRole('button', {
    name: 'Close Guest Access',
  });
  expect(screen.getByText('Guest access open.')).toBeVisible();
  expect(stop).toHaveAttribute('data-battle-action', 'danger');
  expect(stop).toHaveAccessibleDescription(
    `Guest access is open. Closes automatically about ${HOME_DOOR_LINGER_MINUTES} minutes after battle.`,
  );
  expect(screen.queryByText('ABCD EFGH')).not.toBeInTheDocument();
  fireEvent.click(stop);
  await waitFor(() => expect(stop).not.toBeInTheDocument());
  expect(screen.queryByText('Guest access open.')).toBeNull();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/multiplayer/home-door',
    expect.objectContaining({ method: 'DELETE' }),
  );
});

it('still forgets a device after the battle', async () => {
  const device = { deviceId: 'd', displayName: 'Robin', kind: 'browser' };
  current = {
    ...openState,
    status: { ...openState.status, devices: [device] },
  } as never;
  render(control({ status: 'completed' }));
  fireEvent.click(await screen.findByText('Remembered Devices'));
  expect(
    screen.getByText(/ask again. Close Guest Access disconnects all/),
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Forget' }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/multiplayer/home-door',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"action":"forget","deviceId":"d"'),
      }),
    ),
  );
});

it('distinguishes automatic closure from turning off shared designs after the battle', async () => {
  current = {
    addresses,
    status: {
      ...openState.status,
      designs: [{ unitId: 'a', version: 1, name: 'Archer', url: 'x' }],
    },
  };
  render(control({ status: 'completed' }));
  expect(
    await screen.findByRole('button', { name: 'Close Guest Access' }),
  ).toHaveAccessibleDescription(
    `Guest access is open. Battle access closes automatically about ${HOME_DOOR_LINGER_MINUTES} minutes after battle. Shared designs stay available. Turning off also ends the link to 1 shared design.`,
  );
});

describe('allowing a device at home', () => {
  const request = {
    requestId: 'req-bea',
    displayName: 'Bea',
    kind: 'browser',
    word: 'Maple',
  };
  const away = { playerId: 'pid_robin', displayName: 'Robin' };
  function door(changes: Record<string, unknown> = {}) {
    current = {
      addresses,
      status: {
        ...openState.status,
        requests: [request],
        devices: [],
        awayPlayers: [away],
        ...changes,
      },
    };
  }
  function action() {
    const posts = fetchMock.mock.calls.filter(
      ([, init]) => init?.method === 'POST',
    );
    expect(posts).toHaveLength(1);
    const [url, init] = posts[0]!;
    expect(url).toBe('/api/multiplayer/home-door');
    expect(init?.headers).toEqual({
      Authorization: 'Bearer wire',
      'Content-Type': 'application/json',
    });
    return JSON.parse(String(init?.body));
  }
  const allow = () =>
    screen.getByRole('button', { name: /^Allow( Seat Move)?$/ });

  it('puts a pending seat move before Concede, then restores the normal pause order', async () => {
    door();
    render(
      <MatchPauseOverlay
        info={{
          pendingSlots: ['Bravo'],
          reason: 'peer-pending',
          graceRemainingMs: 0,
          pendingExpiresAtMs: null,
        }}
        matchOptions={<button>Concede</button>}
        rejoin={control({ status: 'active', waiting: true, friendAway: true })}
      />,
    );
    const toggle = screen.getByRole('button', { name: 'Pause Options' });
    const cue = await screen.findByText('Seat Request');
    expect(cue).toBeVisible();
    expect(cue.closest('[role=status]')).toBeInTheDocument();
    expect(toggle).toHaveAccessibleDescription('Seat Request');
    expect(screen.getByTestId('home-door-request')).toBeVisible();
    expect(screen.getByTestId('home-door-check-word')).toBeVisible();
    fireEvent.click(toggle);
    const concede = screen.getByRole('button', { name: 'Concede' });
    const request = await screen.findByTestId('home-door-request');
    expect(request).toAppearBefore(concede);
    expect(
      within(request).getByRole('button', { name: 'Allow Seat Move' }),
    ).toBeDisabled();
    fireEvent.click(within(request).getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(request).not.toBeInTheDocument());
    expect(concede).toAppearBefore(
      screen.getByText('Invitation for Other Devices'),
    );
    fireEvent.click(toggle);
    expect(screen.queryByText('Seat Request')).toBeNull();
  });

  it('keeps the lobby invitation and Turn Off together ahead of optional firewall advice', async () => {
    door({ guests: [], port: 3816 });
    render(control());
    const request = await screen.findByTestId('home-door-request');
    const invitation = screen.getByRole('group', { name: 'Lobby Invitation' });
    expect(request).toAppearBefore(invitation);
    const panel = within(invitation);
    expect(panel.getByText(openState.status.url)).toBeVisible();
    expect(panel.getByText('Invitation Code')).toHaveTextContent('ABCD EFGH');
    expect(panel.getByRole('img', { name: /Picture code/ })).toBeVisible();
    expect(
      panel.getByRole('button', { name: 'Turn Off Network' }),
    ).toBeVisible();
    const advice = screen.getByText(/firewall/);
    expect(advice).not.toBeVisible();
    fireEvent.click(screen.getByText('Network Help'));
    expect(advice).toBeVisible();
    expect(advice).toHaveTextContent('3816');
    expect(allow()).toBeEnabled();
  });

  it('compares the word and admits a new lobby player in one press', async () => {
    door();
    render(control());
    const row = await screen.findByTestId('home-door-request');
    expect(row).toHaveTextContent('Bea');
    expect(row).toHaveTextContent('Browser');
    expect(within(row).getByTestId('home-door-check-word')).toHaveTextContent(
      /^Maple$/,
    );
    expect(screen.getByText(/both screens/)).toBeVisible();
    expect(allow()).toBeEnabled();
    fireEvent.click(allow());
    await waitFor(() => expect(row).not.toBeInTheDocument());
    expect(action()).toEqual({
      matchId: 'match-1',
      action: 'allow',
      requestId: 'req-bea',
    });
  });

  it('requires an explicit choice even for one away player and sends only their id', async () => {
    door({
      guests: [
        { ...away, connected: false },
        { displayName: 'Local', playerId: 'pid_local', connected: false },
      ],
    });
    render(control({ status: 'active', friendAway: true }));
    const select = await screen.findByRole('combobox', { name: 'Away Player' });
    expect(select).toHaveValue('');
    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual(['Choose Away Player', 'Robin']);
    expect(allow()).toBeDisabled();
    expect(allow()).toHaveAccessibleDescription(/choose.*away player/i);
    fireEvent.change(select, { target: { value: away.playerId } });
    expect(allow()).toBeEnabled();
    expect(screen.getByText(/old device/)).toBeVisible();
    fireEvent.click(allow());
    await waitFor(() => expect(select).not.toBeInTheDocument());
    expect(action()).toEqual({
      matchId: 'match-1',
      action: 'allow',
      requestId: request.requestId,
      playerId: away.playerId,
    });
  });

  it('can decline a request without a seat, even when everyone is here', async () => {
    door({ awayPlayers: [] });
    render(control({ status: 'active' }));
    const decline = await screen.findByRole('button', { name: 'Decline' });
    expect(allow()).toBeDisabled();
    expect(screen.getByText(/No guest is away/)).toBeVisible();
    expect(allow()).toHaveAccessibleDescription(/no guest is away/i);
    fireEvent.click(decline);
    await waitFor(() => expect(decline).not.toBeInTheDocument());
    expect(action()).toEqual({
      matchId: 'match-1',
      action: 'decline',
      requestId: 'req-bea',
    });
  });

  it('drops a choice as soon as the player returns and keeps other requests separate', async () => {
    jest.useFakeTimers();
    try {
      const requests = [
        request,
        { ...request, requestId: 'req-other', word: 'Elm' },
      ];
      door({ requests });
      render(control({ status: 'active', friendAway: true }));
      const [first, second] = await screen.findAllByTestId('home-door-request');
      fireEvent.change(within(first!).getByRole('combobox'), {
        target: { value: away.playerId },
      });
      const yes = within(first!).getByRole('button', {
        name: 'Allow Seat Move',
      });
      expect(yes).toBeEnabled();
      expect(
        within(second!).getByRole('button', { name: 'Allow Seat Move' }),
      ).toBeDisabled();
      door({ requests, awayPlayers: [] });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(2100);
      });
      expect(yes).toBeDisabled();
      door({ requests });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(2100);
      });
      expect(yes).toBeDisabled();
      expect(within(first!).getByRole('combobox')).toHaveValue('');
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not contradict occupied seats while the first connection poll catches up', async () => {
    door({ guests: [], requests: [] });
    render(control({ full: true }));
    const panel = await screen.findByTestId('home-door-control');
    expect(panel).not.toHaveTextContent(/Nobody has joined|firewall/);
  });

  it.each([false, true])(
    'says that nobody is connected while the open network has no guests (in battle: %s)',
    async (inBattle) => {
      door({
        guests: [],
        requests: [],
        devices: [{ deviceId: 'phone', kind: 'browser', displayName: 'Robin' }],
      });
      await acrossOnePoll(
        control({ status: inBattle ? 'active' : 'lobby' }),
        () => expect(screen.getByText('No home network guests')).toBeVisible(),
        () => door({ requests: [] }),
        () => {
          expect(screen.getByText('Robin (connected)')).toBeVisible();
          expect(screen.queryByText('No home network guests')).toBeNull();
        },
      );
    },
  );

  it('asks for the guests at once when the last seat fills', async () => {
    door({ guests: [], requests: [] });
    const { rerender } = render(control());
    await screen.findByText('No home network guests');
    door({ requests: [] });
    rerender(control({ full: true }));
    // Sooner than the next two-second poll.
    expect(
      await screen.findByText('Robin (connected)', undefined, { timeout: 500 }),
    ).toBeVisible();
  });

  it('keeps a late poll from restoring a forgotten device or a stale connection', async () => {
    jest.useFakeTimers();
    try {
      door({
        requests: [],
        devices: [{ deviceId: 'phone', kind: 'browser', displayName: 'Robin' }],
      });
      const before = current;
      render(control({ full: true }));
      fireEvent.click(await screen.findByText('Remembered Devices'));
      let finish = () => {};
      const delayed = new Promise<void>((resolve) => {
        finish = resolve;
      });
      fetchMock.mockImplementationOnce(async () => {
        await delayed;
        return { ok: true, json: async () => before };
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(2000);
      });
      door({ requests: [], guests: [{ ...away, connected: false }] });
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => current });
      fireEvent.click(screen.getByRole('button', { name: 'Forget' }));
      expect(await screen.findByText('Robin is away.')).toBeVisible();
      await act(async () => {
        finish();
        await delayed;
      });
      expect(screen.queryByText('Robin (connected)')).toBeNull();
      expect(screen.queryByTestId('home-door-device')).toBeNull();
      expect(screen.getByText(/Forgot a device for Robin/)).toHaveTextContent(
        /^Forgot a device for Robin\. It must ask again or use a code\.$/,
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('says that only the host can let a forgotten device back into a battle', async () => {
    door({
      requests: [],
      devices: [{ deviceId: 'phone', kind: 'browser', displayName: 'Bea' }],
    });
    render(control({ status: 'active' }));
    fireEvent.click(await screen.findByText('Remembered Devices'));
    fireEvent.click(screen.getByRole('button', { name: 'Forget' }));
    expect(await screen.findByText(/Forgot a device/)).toHaveTextContent(
      /^Forgot a device for Bea\. It must ask again\.$/,
    );
  });

  it('does not confirm Forget if the host could not save the change', async () => {
    door({
      requests: [],
      devices: [{ deviceId: 'phone', kind: 'browser', displayName: 'Robin' }],
    });
    render(control());
    fireEvent.click(await screen.findByText('Remembered Devices'));
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Could not save the change.' }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Forget' }));
    expect(await screen.findByText('Could not save the change.')).toBeVisible();
    expect(screen.queryByText(/Forgot a device/)).toBeNull();
    expect(screen.getByTestId('home-door-device')).toBeVisible();
  });

  it('forgets the chosen device even when two devices have the same name', async () => {
    door({
      requests: [],
      devices: [
        { deviceId: 'browser1', kind: 'browser', displayName: 'Bea' },
        { deviceId: 'app2', kind: 'mekstation', displayName: 'Bea' },
      ],
    });
    render(control());
    fireEvent.click(await screen.findByText('Remembered Devices'));
    const device = screen
      .getAllByTestId('home-door-device')
      .find((row) => row.textContent?.includes('MekStation'))!;
    expect(screen.getByText(/disconnects/)).toBeVisible();
    fireEvent.click(within(device).getByRole('button', { name: 'Forget' }));
    await waitFor(() => expect(device).not.toBeInTheDocument());
    expect(screen.getByText(/Forgot a device for Bea/)).toBeVisible();
    expect(action()).toEqual({
      matchId: 'match-1',
      action: 'forget',
      deviceId: 'app2',
    });
  });

  it('keeps the request and explains when the server refuses it', async () => {
    door();
    render(control());
    await screen.findByTestId('home-door-request');
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'The player has already returned.' }),
    });
    fireEvent.click(allow());
    expect(
      await screen.findByText('The player has already returned.'),
    ).toBeVisible();
    expect(allow()).toBeEnabled();
  });

  it('does not show another game’s requests or remembered devices', async () => {
    door({
      matchId: 'match-2',
      devices: [{ deviceId: 'app2', kind: 'mekstation', displayName: 'Bea' }],
    });
    render(control());
    await screen.findByText(/still open for another game/);
    expect(screen.queryByTestId('home-door-request')).toBeNull();
    expect(screen.queryByText('Remembered Devices')).toBeNull();
  });
});

it('calls a marked guest away even while their old page is connected', async () => {
  current = openState;
  render(
    control({ status: 'active', friendAway: true, marked: ['pid_robin'] }),
  );
  expect(await screen.findByText('Robin is away.')).toBeVisible();
  expect(screen.queryByText('Robin (connected)')).toBeNull();
});

it.each([
  [true, 3, 'text-card'],
  [undefined, 2, 'font-semibold'],
])(
  'has the heading of its place, in a campaign: %s',
  async (inCampaign, level, look) => {
    render(
      <HomeDoorPanel
        matchId="match-1"
        auth={{ wireToken: 'wire' }}
        inCampaign={inCampaign}
      />,
    );
    const title = await screen.findByRole('heading', {
      name: 'Home Network',
      level,
    });
    expect(title).toHaveClass(look);
    expect(
      screen.getByText('Only people on your home network can join.'),
    ).toBeVisible();
    const join = screen.getByRole('button', { name: 'Let a Friend Join' });
    expect(join.classList.contains('max-sm:w-full')).toBe(!!inCampaign);
  },
);
