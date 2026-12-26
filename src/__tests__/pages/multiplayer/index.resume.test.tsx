/** @spec docs/OPEN-WORK.md R4 — Resume Battle is a lobby choice from the first click. */
import type { NextRouter } from 'next/router';

import { act, fireEvent, render, screen } from '@testing-library/react';
import mitt from 'next/dist/shared/lib/mitt';
import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime';

import { readMultiplayerToken } from '@/pages-modules/multiplayer/multiplayerAuthTokenStore';
import MultiplayerHubPage from '@/pages/multiplayer/index';
import { useIdentityStore } from '@/stores/useIdentityStore';

const router = { push: jest.fn(async (_path: string) => true), events: mitt() };
jest.mock('next/router', () => ({ useRouter: () => router }));
jest.mock('@/pages-modules/multiplayer/usePlayerSession', () => ({
  usePlayerSession: () => [
    { wireToken: 'wire', token: { playerId: 'host' }, displayName: 'Host' },
    jest.fn(),
  ],
}));
jest.mock('@/pages-modules/multiplayer/useDeviceSignIn', () => ({
  useDeviceSignIn: () => ({ asksPassword: false, problem: null }),
}));
jest.mock('@/components/multiplayer/MatchHistory', () => ({
  MatchHistory: () => null,
}));

afterEach(() => {
  jest.restoreAllMocks();
  router.push.mockClear();
  sessionStorage.clear();
  localStorage.clear();
});

const saved = 'd61952a7-49e4-4be6-924a-cff0968b8527';
const playing = '67471b21-8f31-43ac-b892-1acf87cf0a15';
const watching = '4e5555df-1ce8-4bc3-b1a8-4c7707ae3ec2';

async function renderHub({ friend = false, changedNetwork = false } = {}) {
  const resume = Promise.withResolvers<void>();
  const invite = Promise.withResolvers<void>();
  const game = {
    layout: '1v1',
    sides: [
      { players: ['Host'], hasAi: false },
      { players: ['Bea'], hasAi: false },
    ],
    createdAt: '2026-05-10T00:00:00.000Z',
  };
  const list = {
    games: friend
      ? [
          {
            matchId: 'friend',
            displayName: 'Robin',
            address: '192.168.1.20:3816',
            kind: 'battle',
            state: 'following',
            savedBattles: 0,
          },
        ]
      : [],
    lobbies: [],
    spectatable: [
      { ...game, matchId: saved, own: true, resumeHome: true },
      { ...game, matchId: playing, own: true },
      { ...game, matchId: watching, own: false },
    ],
  };
  jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
    if (url === '/api/multiplayer/home-door') {
      await resume.promise;
      if (changedNetwork)
        return {
          ok: false,
          status: 409,
          json: async () => ({ error: 'Choose a network in the battle.' }),
        } as Response;
    }
    if (url === '/api/multiplayer/invites/ROOM02') await invite.promise;
    return { ok: true, status: 200, json: async () => list } as Response;
  });
  // Exercise Next's real links, including the time before routeChangeStart.
  const context = {
    ...router,
    pathname: '/multiplayer',
    asPath: '/multiplayer',
    beforePopState: jest.fn(),
    prefetch: jest.fn(async () => undefined),
  } as unknown as NextRouter;
  const { unmount } = render(
    <RouterContext.Provider value={context}>
      <MultiplayerHubPage />
    </RouterContext.Provider>,
  );
  const home = await screen.findByRole('button', { name: /^Resume Battle/ });
  return { home, resume, invite, unmount, list };
}

it('distinguishes the local profile from the saved guest seat', async () => {
  const original = useIdentityStore.getState();
  useIdentityStore.setState({ asksPassword: false, suggestedName: 'Dana' });
  const { unmount } = await renderHub({ friend: true });
  try {
    expect(
      await screen.findByRole('heading', { name: 'Return as Robin' }),
    ).toBeVisible();
    expect(screen.getByTestId('device-name')).toHaveTextContent(
      'Local Profile · Dana',
    );
    expect(screen.getByRole('button', { name: 'Change Name' })).toBeEnabled();
  } finally {
    unmount();
    useIdentityStore.setState(original, true);
  }
});

it('leads with the saved host battle, then a returning friend, without clearing either join form', async () => {
  const { home, list } = await renderHub({ friend: true });
  const local = screen.getByLabelText('Room Code');
  const address = screen.getByLabelText('Address');
  const primary = () => [...document.querySelectorAll('button.bg-accent')];
  expect(primary()).toEqual([home]);
  expect(
    home.compareDocumentPosition(address) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    address.compareDocumentPosition(local) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.change(local, { target: { value: 'ROOM02' } });
  fireEvent.change(address, { target: { value: '192.168.1.21' } });
  list.spectatable = list.spectatable.filter(
    (match) => match.matchId !== saved,
  );
  await act(async () => {
    fireEvent.click(screen.getByTestId('match-browser-refresh'));
  });
  expect(screen.queryByRole('button', { name: /^Resume Battle/ })).toBeNull();
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Open the Game' }),
  ]);
  expect(screen.getByLabelText('Room Code')).toHaveValue('ROOM02');
  expect(screen.getByLabelText('Address')).toHaveValue('192.168.1.21');
});

it('ignores a late network refusal after the host chooses a different battle', async () => {
  const { home, resume } = await renderHub({ changedNetwork: true });
  fireEvent.click(home);
  fireEvent.click(screen.getByRole('link', { name: /^Return to/ }));
  await act(async () => resume.resolve());
  expect(paths()).toEqual(['/multiplayer/lobby/' + playing]);
  expect(screen.queryByText(/Choose a network/)).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Open on This Computer' }),
  ).toBeNull();
  expect(home).toHaveTextContent('Resume Battle');
});

it('opens the chosen battle locally with the same identity after a network change', async () => {
  const { home, resume } = await renderHub({ changedNetwork: true });
  fireEvent.click(home);
  await act(async () => resume.resolve());
  expect(paths()).toEqual([]);
  const local = screen.getByRole('button', { name: 'Open on This Computer' });
  expect([...document.querySelectorAll('button.bg-accent')]).toEqual([local]);
  await act(async () => {
    fireEvent.click(local);
  });
  expect(paths()).toEqual(['/multiplayer/lobby/' + saved]);
  expect(readMultiplayerToken(saved)?.state.wireToken).toBe('wire');
});

it.each([
  ['Join Match', 'resume'],
  ['Join Match', 'invite'],
  ['Resume Battle', 'resume'],
  ['Resume Battle', 'invite'],
])(
  'keeps the later choice of %s when the %s answer arrives first',
  async (last, first) => {
    const { resume, invite, home } = await renderHub();
    const join = screen.getByRole('button', { name: 'Join Match' });
    fireEvent.change(screen.getByLabelText('Room Code'), {
      target: { value: 'ROOM02' },
    });
    const homeLast = last === 'Resume Battle';
    fireEvent.click(homeLast ? join : home);
    fireEvent.click(homeLast ? home : join);
    expect(router.push).not.toHaveBeenCalled();
    await act(async () => (first === 'resume' ? resume : invite).resolve());
    if (homeLast !== (first === 'resume'))
      expect(router.push).not.toHaveBeenCalled();
    await act(async () => (first === 'resume' ? invite : resume).resolve());
    const destination = homeLast ? saved : 'ROOM02';
    expect(router.push.mock.calls).toEqual([
      ['/multiplayer/lobby/' + destination],
    ]);
    expect(readMultiplayerToken(destination)?.state.wireToken).toBe('wire');
    expect(readMultiplayerToken(homeLast ? 'ROOM02' : saved)).toBeNull();
  },
);

const paths = () => router.push.mock.calls.map(([path]) => path);

describe.each(['clicked', 'started', 'completed'])('later link %s', (stage) => {
  it.each([
    [/^Return to/, '/multiplayer/lobby/' + playing],
    [/^Watch/, '/multiplayer/spectate/' + watching],
    [/^Back to Dashboard/, '/'],
  ] as const)(
    'keeps %s when Resume Battle answers late',
    async (name, path) => {
      const { home, resume, unmount } = await renderHub();
      fireEvent.click(home);
      expect(screen.getByText('Resuming…')).toBeVisible();
      fireEvent.click(screen.getByRole('link', { name }));
      expect(paths()).toEqual([path]);
      if (stage !== 'clicked')
        router.events.emit('routeChangeStart', path, { shallow: false });
      if (stage === 'completed') {
        router.events.emit('routeChangeComplete', path, { shallow: false });
        unmount();
      }
      await act(async () => resume.resolve());
      expect({ paths: paths(), token: readMultiplayerToken(saved) }).toEqual({
        paths: [path],
        token: null,
      });
    },
  );
});

it.each(['route change', 'unmount'])(
  'drops an outstanding Resume Battle on %s without a hub link',
  async (action) => {
    const { home, resume, unmount } = await renderHub();
    fireEvent.click(home);
    if (action === 'unmount') unmount();
    else
      router.events.emit('routeChangeStart', '/settings', { shallow: false });
    await act(async () => resume.resolve());
    expect(paths()).toEqual([]);
    expect(readMultiplayerToken(saved)).toBeNull();
  },
);

it('honors a later Resume Battle even when an earlier link starts routing late', async () => {
  const { home, resume } = await renderHub();
  fireEvent.click(screen.getByRole('link', { name: /^Watch/ }));
  fireEvent.click(home);
  const watch = '/multiplayer/spectate/' + watching;
  router.events.emit('routeChangeStart', watch, { shallow: false });
  await act(async () => resume.resolve());
  expect(paths()).toEqual([watch, '/multiplayer/lobby/' + saved]);
  expect(readMultiplayerToken(saved)?.state.wireToken).toBe('wire');
});

it('opens the resumed battle normally and keeps the sign-in for its own route', async () => {
  const { home, resume, unmount } = await renderHub();
  const path = '/multiplayer/lobby/' + saved;
  router.push.mockImplementationOnce(async (url) => {
    router.events.emit('routeChangeStart', url, { shallow: false });
    router.events.emit('routeChangeComplete', url, { shallow: false });
    return true;
  });
  fireEvent.click(home);
  await act(async () => resume.resolve());
  unmount();
  expect(paths()).toEqual([path]);
  expect(readMultiplayerToken(saved)?.state.wireToken).toBe('wire');
});
