import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { joinCoopCampaign } from '@/pages-modules/gameplay/campaigns/joinCoopCampaign';
import { encodeTokenForWire } from '@/types/multiplayer/Player';
import { RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';

import { HomeDoorGate } from '../HomeDoorGate';
import { navigateHomeEntry } from '../HomeDoorReturn';
jest.mock('../HomeDoorReturn', () => ({
  ...jest.requireActual('../HomeDoorReturn'),
  navigateHomeEntry: jest.fn(),
}));
import { readMultiplayerToken } from '../multiplayerAuthTokenStore';

const mockRouter = {
  isReady: true,
  pathname: '/multiplayer/lobby/[roomCode]',
  query: { roomCode: 'ABC234' } as Record<string, string>,
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

jest.mock('@/pages-modules/gameplay/campaigns/joinCoopCampaign', () => ({
  joinCoopCampaign: jest.fn(),
}));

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
  jest.mocked(navigateHomeEntry).mockClear();
  fetchMock.mockReset().mockResolvedValue({
    ok: true,
    json: async () => ({
      token,
      displayName: 'Robin',
      matchId: 'match-1',
      roomCode: 'ABC234',
    }),
  });
  jest.mocked(joinCoopCampaign).mockReset().mockResolvedValue('camp-1');
  mockRouter.query = { roomCode: 'ABC234' };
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
    signal: expect.any(AbortSignal),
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
    await screen.findByText(/only play the game you were invited to/),
  ).toBeInTheDocument();
  expect(screen.queryByText('the page')).not.toBeInTheDocument();
});

it('requires the game the guest confirmed even if the listener changes while the page loads', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  mockRouter.query.game = 'previous-game';
  render(page());
  expect(await screen.findByText(/choose Ask to Join/i)).toBeVisible();
  expect(screen.queryByText('the page')).toBeNull();
  expect(readMultiplayerToken('ABC234')).toBeNull();
});

const running = 'd61952a7-49e4-4be6-924a-cff0968b8527';

it.each<Record<string, string>>([
  { roomCode: running, link: 'Ask to Join' },
  { roomCode: 'ABC234', game: running, link: 'Back to Join Options' },
])(
  'keeps the chosen battle across an interrupted first load at $roomCode',
  async ({ link, ...query }) => {
    document.cookie = 'mekstation_door=1; Path=/';
    mockRouter.query = query;
    jest.useFakeTimers();
    try {
      fetchMock
        .mockRejectedValueOnce(new Error('host restarting'))
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            token,
            displayName: 'Robin',
            matchId: running,
            roomCode: query.roomCode,
          }),
        });
      render(page());
      const retry = await screen.findByRole('link', { name: link });
      expect(retry).toHaveAttribute('href', '/?game=' + running);
      expect(screen.getByText('Waiting for the Host')).toBeVisible();
      expect(screen.queryByText('the page')).toBeNull();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(RECONNECT_MAX_MS);
      });
      expect(screen.getByText('the page')).toBeVisible();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  },
);

it('returns by game when the interrupted lobby resumes under its running URL', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  mockRouter.query = { roomCode: 'ABC234', game: running };
  jest.useFakeTimers();
  try {
    fetchMock
      .mockRejectedValueOnce(new Error('host restarting'))
      .mockResolvedValue({
        ok: true,
        json: async () => ({
          token,
          displayName: 'Robin',
          matchId: running,
          roomCode: running,
        }),
      });
    render(page());
    await screen.findByText('Waiting for the Host');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(RECONNECT_MAX_MS);
    });
    expect(screen.queryByText('the page')).toBeNull();
    expect(navigateHomeEntry).toHaveBeenCalledWith(
      '/?game=' + running,
      'replace',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to the Game' }));
    expect(navigateHomeEntry).toHaveBeenLastCalledWith('/?game=' + running);
    expect(readMultiplayerToken('ABC234')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

it('stops the initial retry when a different game answers a running bookmark', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  mockRouter.query = { roomCode: running };
  jest.useFakeTimers();
  try {
    fetchMock.mockRejectedValueOnce(new Error('host restarting'));
    render(page());
    await screen.findByRole('link', { name: 'Ask to Join' });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(RECONNECT_MAX_MS * 3);
    });
    expect(screen.getByText('Join Again')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ask to Join' })).toHaveAttribute(
      'href',
      '/?game=' + running,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('the page')).toBeNull();
    expect(readMultiplayerToken('ABC234')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

it('an hourly renewal cannot replace this tab’s confirmed seat with another game', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  jest.useFakeTimers();
  try {
    render(page());
    await screen.findByText('the page');
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        token,
        displayName: 'Robin',
        matchId: 'match-2',
        roomCode: 'ABC234',
      }),
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_600_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(readMultiplayerToken('ABC234')?.matchId).toBe('match-1');
  } finally {
    jest.useRealTimers();
  }
});

it('joins the co-op campaign before one of its pages mounts', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({
      token,
      displayName: 'Robin',
      matchId: 'session-1',
      roomCode: 'ABC234',
      campaignId: 'camp-1',
    }),
  });
  mockRouter.pathname = '/gameplay/campaigns/[id]/missions';
  mockRouter.query = { id: 'camp-1' };
  let joined = (_id: string): void => undefined;
  jest
    .mocked(joinCoopCampaign)
    .mockReturnValue(new Promise((resolve) => (joined = resolve)));
  render(page());
  await waitFor(() =>
    expect(joinCoopCampaign).toHaveBeenCalledWith(
      expect.objectContaining({ roomCode: 'ABC234' }),
    ),
  );
  expect(readCoopCampaignToken('session-1')).toMatchObject({
    playerId: 'pid_guest',
    wireToken: token,
  });
  expect(screen.queryByText('the page')).not.toBeInTheDocument();
  joined('camp-1');
  expect(await screen.findByText('the page')).toBeInTheDocument();
});

it.each([
  ['/gameplay/campaigns/[id]', { id: 'camp-1' }],
  ['/gameplay/encounters/[id]', { id: 'mission-1' }],
])(
  'waits out a network fault on %s and returns by itself',
  async (pathname, query) => {
    document.cookie = 'mekstation_door=1; Path=/';
    mockRouter.pathname = pathname;
    mockRouter.query = query;
    jest.useFakeTimers();
    try {
      fetchMock.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({
        ok: true,
        json: async () => ({
          token,
          displayName: 'Robin',
          matchId: 'session-1',
          roomCode: 'ABC234',
          campaignId: 'camp-1',
        }),
      });
      render(page());
      expect(
        await screen.findByRole('heading', { name: 'Waiting for the Host' }),
      ).toBeVisible();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(RECONNECT_MAX_MS - 100);
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(100);
      });
      expect(screen.getByText('the page')).toBeVisible();
    } finally {
      jest.useRealTimers();
    }
  },
);

it('goes to a new address of the game when the friend’s own MekStation asks', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  // A forgotten device: the tab still says Join Again.
  fetchMock.mockResolvedValue({ ok: false, status: 403 });
  const { unmount } = render(page());
  await screen.findByRole('heading', { name: 'Join Again' });
  const answer = jest.fn();
  const send = (data: unknown) =>
    fireEvent(
      window,
      Object.assign(new Event('message'), {
        data,
        ports: [{ postMessage: answer }],
      }),
    );
  const type = 'mekstation:open-game';
  const pass = '/door/enter?pass=x&game=match-1';
  send({ type, url: 'http://elsewhere.test' + pass });
  send({ type, url: window.location.origin + '/api/door/identity' });
  send({ type, url: 'no address' });
  send(null);
  expect(answer).not.toHaveBeenCalled();
  expect(navigateHomeEntry).not.toHaveBeenCalled();
  send({ type, url: window.location.origin + pass });
  expect(answer).toHaveBeenCalledTimes(1);
  expect(navigateHomeEntry).toHaveBeenCalledWith(
    window.location.origin + pass,
    'replace',
  );
  unmount();
  send({ type, url: window.location.origin + pass });
  expect(answer).toHaveBeenCalledTimes(1);
});

it('refuses another campaign than the one the door is open for', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({
      token,
      displayName: 'Robin',
      matchId: 'session-1',
      roomCode: 'ABC234',
      campaignId: 'camp-1',
    }),
  });
  mockRouter.pathname = '/gameplay/campaigns/[id]';
  mockRouter.query = { id: 'camp-2' };
  render(page());
  expect(
    await screen.findByText(/only play the game you were invited to/),
  ).toBeInTheDocument();
});

it('says so when the host has closed the door', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  fetchMock.mockRejectedValue(new Error('offline'));
  render(page());
  await waitFor(() =>
    expect(screen.getByText(/choose Ask to Join/i)).toBeInTheDocument(),
  );
  expect(screen.queryByText('the page')).not.toBeInTheDocument();
});

it('gives a guest refused during page load both ways to join again', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  fetchMock.mockResolvedValue({ ok: false, status: 403 });
  render(page());
  expect(
    await screen.findByRole('heading', { name: 'Join Again' }),
  ).toBeVisible();
  expect(
    screen.getByText(
      /may have removed this device, opened another game or started the battle/,
    ),
  ).toBeVisible();
  expect(screen.getByText(/works only while the lobby is open/)).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Back to Join Options' }),
  ).toHaveAttribute('href', '/');
  expect(screen.queryByText('the page')).not.toBeInTheDocument();
});

it('keeps treating an open page as a guest after the marker cookie expires', async () => {
  document.cookie = 'mekstation_door=1; Path=/';
  const { rerender } = render(page());
  await screen.findByText('the page');
  document.cookie = 'mekstation_door=; Max-Age=0; Path=/';
  mockRouter.pathname = '/multiplayer';
  rerender(page());
  expect(screen.queryByText('the page')).toBeNull();
  expect(
    screen.getByText(/only play the game you were invited to/),
  ).toBeVisible();
});
