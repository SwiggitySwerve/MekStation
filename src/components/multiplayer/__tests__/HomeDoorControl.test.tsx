import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { HomeDoorControl } from '../HomeDoorControl';

const addresses = [
  { name: 'eno1', address: '192.168.1.20' },
  { name: 'cni0', address: '10.42.0.1' },
];
const openState = {
  addresses,
  status: {
    open: true,
    url: 'http://192.168.1.20:3816',
    code: 'ABCDEFGH',
    roomCode: 'ABC234',
    guests: [{ displayName: 'Robin', connected: true }],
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

const control = (props: { host?: string; status?: string } = {}) => (
  <HomeDoorControl
    room="ABC234"
    auth={{ wireToken: 'wire', token: { playerId: 'pid_host' } }}
    session={{
      lobbyState: {
        hostPlayerId: props.host ?? 'pid_host',
        status: props.status ?? 'lobby',
      },
    }}
  />
);

it('draws nothing for a player who is not the host', () => {
  const { container } = render(control({ host: 'pid_other' }));
  expect(container).toBeEmptyDOMElement();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('asks which network when there are several, then shows the code', async () => {
  render(control());
  const start = await screen.findByRole('button', {
    name: 'Let a Friend Join',
  });
  expect(start).toBeDisabled();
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
      body: JSON.stringify({ address: '192.168.1.20', roomCode: 'ABC234' }),
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Turn Off' }));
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

it('during the battle keeps to one row with the code and Turn Off', async () => {
  current = openState;
  render(control({ status: 'active' }));
  expect(await screen.findByText('ABCD EFGH')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Turn Off' })).toBeEnabled();
  expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
});

it('offers this game while the connection is open for another one', async () => {
  current = {
    ...openState,
    addresses: addresses.slice(0, 1),
    status: { ...openState.status, roomCode: 'XYZ789' },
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

// A host who came back by the match itself has no room code to compare.
it('during the battle can turn off a connection open for another room', async () => {
  current = {
    ...openState,
    status: { ...openState.status, roomCode: 'XYZ789' },
  };
  render(control({ status: 'active' }));
  expect(
    await screen.findByText('Your home network connection is open.'),
  ).toBeVisible();
  expect(screen.queryByText('ABCD EFGH')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Turn Off' }));
  await waitFor(() =>
    expect(screen.queryByRole('button')).not.toBeInTheDocument(),
  );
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
      roomCode: '',
      code: '',
      guests: [],
      designs,
    },
  };
  render(control());
  expect(
    await screen.findByRole('button', { name: 'Let a Friend Join' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Turn Off' })).toBeNull();

  current = { addresses, status: { ...openState.status, designs } };
  expect(
    await screen.findByText(
      'Turning off also ends the link to 1 shared design.',
      {},
      { timeout: 4000 },
    ),
  ).toBeInTheDocument();
});
