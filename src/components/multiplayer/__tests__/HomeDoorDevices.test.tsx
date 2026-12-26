/** @spec docs/OPEN-WORK.md R5 — identify a guest before moving or forgetting a device. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { HomeDoorDevices } from '../HomeDoorDevices';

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
  requests: [
    {
      kind: 'browser',
      word: 'Maple',
      displayName: 'Bea',
      requestId: 'request',
    },
  ],
  devices: ['old-private', 'new-private'].map((deviceId) => ({
    deviceId,
    kind: 'browser' as const,
    displayName: 'Bea',
  })),
  awayPlayers: ['first-private', 'second-private'].map((playerId) => ({
    playerId,
    displayName: 'Bea',
  })),
} as const;

it('distinguishes matching browsers in approval order and forgets only the chosen one', async () => {
  const decide = jest.fn(async () => undefined);
  render(<HomeDoorDevices status={status} inBattle onDecide={decide} />);
  fireEvent.click(screen.getByText('Remembered Devices'));
  const [first, second] = screen.getAllByTestId('home-door-device');
  expect(first!.textContent).not.toEqual(second!.textContent);
  expect(first).toHaveTextContent('Bea · Browser 1');
  expect(second).toHaveTextContent('Bea · Browser 2');
  expect(screen.getByText(/order you allowed them/)).toBeVisible();
  expect(document.body.textContent).not.toContain('private');
  fireEvent.click(
    screen.getByRole('button', { name: 'Forget Bea · Browser 2' }),
  );
  await waitFor(() =>
    expect(decide).toHaveBeenCalledWith({
      action: 'forget',
      deviceId: 'new-private',
    }),
  );
});

it('distinguishes away guests even when an older status omits their seats', () => {
  render(
    <HomeDoorDevices
      status={status}
      inBattle
      onDecide={async () => undefined}
    />,
  );
  const [, first, second] = screen.getAllByRole('option');
  expect(first!.textContent).not.toEqual(second!.textContent);
  expect(first).toHaveTextContent('Player 1 · Bea');
  expect(second).toHaveTextContent('Player 2 · Bea');
  expect(document.body.textContent).not.toContain('private');
});

it('keeps the selected public seat through a refresh and sends its original player id', async () => {
  const decide = jest.fn(async () => undefined);
  const players = status.awayPlayers.map((player, i) => ({
    ...player,
    seat: { side: 'Bravo', seatNumber: i === 0 ? 3 : 1 },
  }));
  const panel = (awayPlayers: typeof players) => (
    <HomeDoorDevices
      status={{ ...status, awayPlayers }}
      inBattle
      onDecide={decide}
    />
  );
  const { rerender } = render(panel(players));
  const select = screen.getByRole('combobox', { name: 'Away Player' });
  const choice = screen.getByRole('option', { name: 'Bravo 1 · Bea' });
  fireEvent.change(select, { target: { value: choice.getAttribute('value') } });
  rerender(panel([...players].reverse()));
  expect(select).toHaveDisplayValue('Bravo 1 · Bea');
  fireEvent.click(screen.getByRole('button', { name: 'Allow Seat Move' }));
  await waitFor(() =>
    expect(decide).toHaveBeenCalledWith({
      action: 'allow',
      requestId: 'request',
      playerId: 'second-private',
    }),
  );
});
