/** @spec docs/OPEN-WORK.md R4 — Resume Battle is a lobby choice from the first click. */
import type { NextRouter } from 'next/router';

import { act, fireEvent, render, screen } from '@testing-library/react';
import mitt from 'next/dist/shared/lib/mitt';
import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime';

import { readMultiplayerToken } from '@/pages-modules/multiplayer/multiplayerAuthTokenStore';
import MultiplayerHubPage from '@/pages/multiplayer/index';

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
jest.mock('@/components/multiplayer/AwayGames', () => ({
  AwayGames: () => null,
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

async function renderHub() {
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
    lobbies: [],
    spectatable: [
      { ...game, matchId: saved, own: true, resumeHome: true },
      { ...game, matchId: playing, own: true },
      { ...game, matchId: watching, own: false },
    ],
  };
  jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
    if (url === '/api/multiplayer/home-door') await resume.promise;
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
  return { home, resume, invite, unmount };
}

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
