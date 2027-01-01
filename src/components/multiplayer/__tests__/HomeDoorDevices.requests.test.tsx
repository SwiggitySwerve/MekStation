/** @spec docs/OPEN-WORK.md R2, R5 — the host can see what each decision grants. */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import type { IHomeDoorStatus } from '@/lib/multiplayer/homeDoorStatus';

import { HomeDoorPanel } from '../HomeDoorControl';
import { HomeDoorDevices } from '../HomeDoorDevices';

const request = {
  requestId: 'request',
  kind: 'browser',
  displayName: 'Sky',
  word: 'Grape',
} as const;
const status = {
  open: true,
  address: 'localhost',
  port: 3816,
  url: 'http://localhost:3816',
  code: 'ABCDEFGH',
  matchId: 'battle',
  roomCode: 'ABC234',
  guests: [],
  designs: [],
  requests: [request],
} as const;
const decide = async () => undefined;

it('pairs each join request with its word and explains the choice before approval', () => {
  const other = {
    ...request,
    requestId: 'other',
    kind: 'mekstation' as const,
    word: 'Apple',
  };
  render(
    <HomeDoorDevices
      status={{ ...status, requests: [request, other] }}
      inBattle={false}
      onDecide={decide}
    />,
  );
  const rows = screen.getAllByTestId('home-door-request');
  for (const [index, device, word] of [
    [0, 'Browser', 'Grape'],
    [1, 'MekStation', 'Apple'],
  ] as const) {
    const row = within(rows[index]!);
    expect(row.getByRole('heading', { name: 'Join Request' })).toBeVisible();
    expect(rows[index]).toHaveTextContent(`Sky · ${device}`);
    expect(row.getByTestId('home-door-check-word')).toHaveTextContent(word);
    const [decline, allow] = row.getAllByRole('button');
    expect(decline).toHaveAccessibleName('Decline');
    expect(allow).toHaveAccessibleName('Allow');
    expect(decline).toHaveAccessibleDescription(expect.stringContaining(word));
    expect(allow).toHaveAccessibleDescription(expect.stringContaining(word));
    expect(allow).toHaveAccessibleDescription(
      /both screens.*future lobbies without a code/,
    );
  }
});

it('keeps the seat label and ties the transfer warning to the selected player and requesting device', () => {
  const awayPlayers = ['Alpha', 'Bravo'].map((side) => ({
    playerId: `private-${side}`,
    displayName: 'Robin',
    seat: { side, seatNumber: 1 },
  }));
  render(
    <HomeDoorDevices
      status={{ ...status, awayPlayers }}
      inBattle
      onDecide={decide}
    />,
  );
  const allow = screen.getByRole('button', { name: 'Allow Seat Move' });
  const picker = screen.getByLabelText('Away Player', { selector: 'select' });
  expect(allow).toHaveAttribute('data-battle-action', 'primary');
  expect(allow.textContent).toBe('');
  expect(picker).toHaveClass('min-h-11', 'min-w-0', 'bg-transparent');
  expect(picker.closest('label')).toHaveClass('min-w-0');
  expect(allow).toBeDisabled();
  expect(allow).toHaveAccessibleDescription(
    /Choose an away player.*Sky’s browser/,
  );
  fireEvent.change(picker, { target: { value: 'private-Bravo' } });
  expect(screen.getByText('Away Player')).toBeVisible();
  expect(allow).toBeEnabled();
  expect(allow).toHaveAccessibleDescription(
    /Bravo 1 · Robin’s seat to Sky’s browser.*old device disconnects/,
  );
  expect(screen.getByText('The old device disconnects.')).toBeVisible();
  expect(allow.closest('[data-seat-confirmation]')).toContainElement(
    screen.getByText('The old device disconnects.'),
  );
  expect(allow).not.toHaveAccessibleDescription(
    /private|Alpha|Choose an away player/,
  );
});

it('keeps the word beside the answers and refuses a click if the word scrolls out before dispatch', () => {
  const onDecide = jest.fn(async () => undefined);
  render(
    <div data-battle-scroll="">
      <HomeDoorDevices
        status={{
          ...status,
          awayPlayers: [{ playerId: 'cal', displayName: 'Cal' }],
        }}
        inBattle
        onDecide={onDecide}
      />
    </div>,
  );
  const allow = screen.getByRole('button', { name: 'Allow Seat Move' });
  const word = screen.getByTestId('home-door-check-word');
  expect(allow.closest('[data-seat-confirmation]')).toContainElement(word);
  expect(
    screen
      .getByRole('button', { name: 'Decline' })
      .querySelector('[data-icon-name="unavailable"]'),
  ).toBeInTheDocument();
  const body = allow.closest<HTMLElement>('[data-battle-scroll]')!;
  const bounds = (top: number) =>
    ({
      top,
      bottom: top + 44,
      left: 0,
      right: 120,
      height: 44,
      width: 120,
    }) as DOMRect;
  jest.spyOn(body, 'getBoundingClientRect').mockReturnValue(bounds(50));
  const box = jest
    .spyOn(word, 'getBoundingClientRect')
    .mockReturnValue(bounds(50));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'cal' } });
  expect(allow).toBeEnabled();
  box.mockReturnValue(bounds(49));
  fireEvent.click(allow);
  expect(onDecide).not.toHaveBeenCalled();
  fireEvent.scroll(body);
  expect(allow).toBeDisabled();
  box.mockReturnValue(bounds(50));
  fireEvent.scroll(body);
  expect(allow).toBeEnabled();
});

it('explains a blocked transfer without suggesting approval', () => {
  render(<HomeDoorDevices status={status} inBattle onDecide={decide} />);
  expect(
    screen.getByRole('button', { name: 'Allow Seat Move' }),
  ).toHaveAccessibleDescription(/No guest is away.*Decline/);
  expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
  expect(screen.queryByText(/both screens|future lobbies/)).toBeNull();
});

it('explains lost access beside Forget without assuming a matching name is connected', () => {
  render(
    <HomeDoorDevices
      status={{
        ...status,
        requests: [],
        guests: [{ displayName: 'Pat', playerId: 'private', connected: true }],
        devices: [
          { displayName: 'Pat', deviceId: 'other', kind: 'mekstation' },
        ],
      }}
      inBattle={false}
      onDecide={decide}
    />,
  );
  fireEvent.click(screen.getByText('Remembered Devices'));
  expect(
    screen.getByRole('button', { name: 'Forget' }),
  ).toHaveAccessibleDescription(
    /may disconnect and must ask again or use a code\. Turn Off Network disconnects all\./,
  );
  expect(screen.getByTestId('home-door-device')).toHaveTextContent(
    'Approved for future lobbies.',
  );
  expect(screen.getByTestId('home-door-device')).not.toHaveTextContent(
    /connected/i,
  );
});

it('keeps the selected seat visible while the host opens and closes the invitation', async () => {
  const original = global.fetch;
  const state = {
    addresses: [],
    status: {
      ...status,
      awayPlayers: [{ playerId: 'private', displayName: 'Robin' }],
      devices: [{ displayName: 'Robin', kind: 'browser', deviceId: 'old' }],
    },
  };
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => state,
  })) as unknown as typeof fetch;
  try {
    render(
      <HomeDoorPanel
        matchId="battle"
        auth={{ wireToken: 'wire' }}
        inBattle
        friendAway
        waiting
      />,
    );
    const row = within(await screen.findByTestId('home-door-request'));
    const picker = row.getByRole('combobox');
    fireEvent.change(picker, { target: { value: 'private' } });
    const share = screen.getByText('Invitation for Other Devices');
    for (const open of [true, false]) {
      fireEvent.click(share);
      expect(share.closest('details')?.open).toBe(open);
      expect(picker).toBeVisible();
      expect(picker).toHaveDisplayValue('Robin');
      expect(
        row.getByRole('button', { name: 'Allow Seat Move' }),
      ).toHaveAccessibleDescription(/Robin’s seat to Sky’s browser/);
    }
  } finally {
    global.fetch = original;
  }
});

it('puts the pending decision before setup and hands priority back after Decline', async () => {
  const original = global.fetch;
  const priority = jest.fn();
  global.fetch = jest.fn(async (_url: string, init?: RequestInit) => ({
    ok: true,
    json: async () => ({
      addresses: [],
      status: init?.method === 'POST' ? { ...status, requests: [] } : status,
    }),
  })) as unknown as typeof fetch;
  try {
    render(
      <HomeDoorPanel
        matchId="battle"
        auth={{ wireToken: 'wire' }}
        onPendingChange={priority}
      />,
    );
    const allow = await screen.findByRole('button', { name: 'Allow' });
    expect(allow).toAppearBefore(screen.getByText(status.url));
    expect(allow).toHaveClass('bg-accent');
    const invitation = screen.getByRole('group', { name: 'Lobby Invitation' });
    const controls = within(invitation).getByRole('group', {
      name: 'Network Controls',
    });
    expect(
      within(controls).getByRole('button', { name: 'Turn Off Network' }),
    ).toBeVisible();
    expect(within(controls).getByText('Network Help')).toBeVisible();
    expect(screen.getByText('Invitation Code')).toAppearBefore(controls);
    expect(screen.getByText(status.url)).toAppearBefore(controls);
    expect(controls).toHaveClass('basis-full');
    const picture = within(invitation).getByRole('img');
    expect(picture).toBeVisible();
    expect(priority).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(priority).toHaveBeenLastCalledWith(false));
    expect(allow).not.toBeInTheDocument();
  } finally {
    global.fetch = original;
  }
});

it('keeps the transfer prerequisite and consequence next to Allow, separate from future access', () => {
  const awayPlayers = [{ playerId: 'away', displayName: 'Robin' }];
  render(
    <HomeDoorDevices
      status={{ ...status, awayPlayers }}
      inBattle
      onDecide={decide}
    />,
  );
  expect(screen.getByRole('heading', { name: 'Move Seat' })).toBeVisible();
  const allow = screen.getByRole('button', { name: 'Allow Seat Move' });
  expect(allow).toHaveAccessibleDescription(
    /future lobbies.*Choose an away player.*Sky’s browser/,
  );
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'away' } });
  expect(allow).toHaveAccessibleDescription(
    /future lobbies.*Allow moves Robin’s seat to Sky’s browser.*old device disconnects/,
  );
});

it('identifies the current game as the destination for a new arrival', () => {
  render(
    <HomeDoorDevices status={status} inBattle={false} onDecide={decide} />,
  );
  const allow = screen.getByRole('button', { name: 'Allow' });
  expect(allow).toHaveAccessibleDescription(
    /Sky · Browser.*Grape.*join this game.*future lobbies without a code/,
  );
  // On a wide panel the buttons sit beside the word. Permission uses both columns.
  expect(allow.parentElement).toHaveClass('@lg:row-start-1', '@lg:col-start-2');
  expect(
    screen.getByText(/join this game and future lobbies/).parentElement,
  ).toHaveClass('col-span-full');
});

it('explains that a forgotten device needs host approval to rejoin a running battle', () => {
  render(
    <HomeDoorDevices
      status={{
        ...status,
        requests: [],
        devices: [{ displayName: 'Pat', deviceId: 'phone', kind: 'browser' }],
      }}
      inBattle
      onDecide={decide}
    />,
  );
  fireEvent.click(screen.getByText('Remembered Devices'));
  const forget = screen.getByRole('button', { name: 'Forget' });
  expect(forget).toHaveAccessibleDescription(
    /may disconnect and must ask again\. Turn Off Network disconnects all\./,
  );
  expect(forget).not.toHaveAccessibleDescription(/code/);
});

it('identifies each remembered device in its own Forget description even when names match', () => {
  render(
    <HomeDoorDevices
      status={{
        ...status,
        requests: [],
        devices: [
          { displayName: 'Pat', deviceId: 'private-one', kind: 'browser' },
          { displayName: 'Pat', deviceId: 'private-two', kind: 'mekstation' },
        ],
      }}
      inBattle={false}
      onDecide={decide}
    />,
  );
  const summary = screen.getByText('Remembered Devices');
  fireEvent.click(summary);
  const [browser, app] = screen.getAllByRole('button', { name: 'Forget' });
  expect(browser).toHaveAccessibleDescription(/Pat · Browser.*disconnects/);
  expect(app).toHaveAccessibleDescription(/Pat · MekStation.*disconnects/);
  expect(app).not.toHaveAccessibleDescription(/private|Browser/);
});

it('leads with sharing between requests and keeps the open device list through a decision', async () => {
  const original = global.fetch;
  const device = {
    displayName: 'Pat',
    deviceId: 'phone',
    kind: 'browser',
  } as const;
  const idle = { ...status, requests: [], devices: [device] };
  let current: IHomeDoorStatus = idle;
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ addresses: [], status: current }),
  })) as unknown as typeof fetch;
  jest.useFakeTimers();
  try {
    render(<HomeDoorPanel matchId="battle" auth={{ wireToken: 'wire' }} />);
    const summary = await screen.findByText('Remembered Devices');
    const share = screen.getByRole('group', { name: 'Lobby Invitation' });
    expect(share).toAppearBefore(summary);
    fireEvent.click(summary);
    current = { ...status, devices: [device] };
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2100);
    });
    const decline = screen.getByRole('button', { name: 'Decline' });
    expect(decline).toAppearBefore(share);
    current = idle;
    fireEvent.click(decline);
    await waitFor(() => expect(share).toAppearBefore(summary));
    const forget = screen.getByRole('button', { name: 'Forget' });
    expect(forget).toBeVisible();
    current = { ...idle, devices: [] };
    fireEvent.click(forget);
    const confirmation = await screen.findByText(/Forgot a device for Pat/);
    expect(confirmation).toAppearBefore(share);
    expect(confirmation).toHaveTextContent(
      /It must ask again or use a code\.$/,
    );
  } finally {
    jest.useRealTimers();
    global.fetch = original;
  }
});

it.each([true, false])(
  'separates approval from the current connection in a short note (in battle: %s)',
  async (inBattle) => {
    const original = global.fetch;
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        addresses: [],
        status: {
          ...status,
          requests: [],
          // The same name does not prove that this is the same device.
          guests: [
            { displayName: 'Pat', playerId: 'private', connected: true },
          ],
          devices: [{ displayName: 'Pat', deviceId: 'phone', kind: 'browser' }],
        },
      }),
    })) as unknown as typeof fetch;
    try {
      render(
        <HomeDoorPanel
          matchId="battle"
          auth={{ wireToken: 'wire' }}
          inBattle={inBattle}
          playerIds={inBattle ? ['private'] : undefined}
        />,
      );
      fireEvent.click(await screen.findByText('Remembered Devices'));
      const connection = screen.getByText('Pat (connected)');
      expect(connection).toBeVisible();
      const device = screen.getByTestId('home-door-device');
      expect(device).not.toContainElement(connection);
      expect(device).not.toHaveTextContent(/connected|away|private/i);
      expect(device).toHaveTextContent('Approved for future lobbies.');
      const forget = within(device).getByRole('button', { name: 'Forget' });
      expect(forget).toHaveAccessibleDescription(
        /Pat · Browser.*Forgotten devices may disconnect/,
      );
    } finally {
      global.fetch = original;
    }
  },
);

it('leaves room for the seats below the open device list on a phone', () => {
  render(
    <HomeDoorDevices
      status={{
        ...status,
        requests: [],
        devices: [{ displayName: 'Pat', deviceId: 'phone', kind: 'browser' }],
      }}
      inBattle={false}
      onDecide={decide}
    />,
  );
  const device = screen.getByTestId('home-door-device');
  expect(device.closest('fieldset')).toHaveClass('last:mb-0');
});
