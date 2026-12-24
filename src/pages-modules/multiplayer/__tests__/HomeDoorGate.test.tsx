import { render, screen, waitFor } from '@testing-library/react';

import { encodeTokenForWire } from '@/types/multiplayer/Player';

import { HomeDoorGate } from '../HomeDoorGate';
import { readMultiplayerToken } from '../multiplayerAuthTokenStore';

const mockRouter = {
  pathname: '/multiplayer/lobby/[roomCode]',
  query: { roomCode: 'ABC234' } as Record<string, string>,
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

const token = encodeTokenForWire({
  playerId: 'pid_guest',
  issuedAt: '2026-12-24T00:00:00.000Z',
  expiresAt: '2026-12-24T06:00:00.000Z',
  publicKey: 'a',
  signature: 'b',
  scope: { kind: 'match', id: 'match-1' },
});
const fetchMock = jest.fn();
const page = () => (
  <HomeDoorGate>
    <p>the page</p>
  </HomeDoorGate>
);

beforeEach(() => {
  window.sessionStorage.clear();
  fetchMock.mockReset().mockResolvedValue({
    ok: true,
    json: async () => ({ token, displayName: 'Robin', matchId: 'match-1' }),
  });
  global.fetch = fetchMock;
  mockRouter.pathname = '/multiplayer/lobby/[roomCode]';
});
afterEach(() => {
  document.cookie = 'mekstation_door=; Max-Age=0; Path=/';
});

it('changes nothing for the host', () => {
  render(page());
  expect(screen.getByText('the page')).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('gives a guest their own identity before the lobby mounts', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  render(page());
  expect(screen.queryByText('the page')).not.toBeInTheDocument();
  expect(await screen.findByText('the page')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith('/api/door/identity', {
    method: 'POST',
  });
  expect(readMultiplayerToken('ABC234')).toMatchObject({
    matchId: 'match-1',
    state: { displayName: 'Robin', wireToken: token },
  });
});

it('refuses every other screen in plain words', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  mockRouter.pathname = '/gameplay/campaigns';
  render(page());
  expect(
    await screen.findByText(/co-op campaign from another computer/),
  ).toBeInTheDocument();
  expect(screen.queryByText('the page')).not.toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('says so when the host has closed the door', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  fetchMock.mockRejectedValue(new Error('offline'));
  render(page());
  await waitFor(() =>
    expect(screen.getByText(/Ask the host/)).toBeInTheDocument(),
  );
  expect(screen.queryByText('the page')).not.toBeInTheDocument();
});
