/** @spec docs/OPEN-WORK.md R4 — Resume Battle is a lobby choice from the first click. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import mitt from 'next/dist/shared/lib/mitt';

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

it.each([
  ['Join Match', 'resume'],
  ['Join Match', 'invite'],
  ['Resume Battle', 'resume'],
  ['Resume Battle', 'invite'],
])(
  'keeps the later choice of %s when the %s answer arrives first',
  async (last, first) => {
    const resume = Promise.withResolvers<void>();
    const invite = Promise.withResolvers<void>();
    const list = {
      lobbies: [],
      spectatable: [
        {
          matchId: 'saved',
          own: true,
          resumeHome: true,
          layout: '1v1',
          sides: [
            { players: ['Host'], hasAi: false },
            { players: ['Bea'], hasAi: false },
          ],
          createdAt: '2026-05-10T00:00:00.000Z',
        },
      ],
    };
    jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
      if (url === '/api/multiplayer/home-door') await resume.promise;
      if (url === '/api/multiplayer/invites/ROOM02') await invite.promise;
      return { ok: true, status: 200, json: async () => list } as Response;
    });
    render(<MultiplayerHubPage />);
    const home = await screen.findByRole('button', { name: /^Resume Battle/ });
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
    const destination = homeLast ? 'saved' : 'ROOM02';
    expect(router.push.mock.calls).toEqual([
      ['/multiplayer/lobby/' + destination],
    ]);
    expect(readMultiplayerToken(destination)?.state.wireToken).toBe('wire');
    expect(readMultiplayerToken(homeLast ? 'ROOM02' : 'saved')).toBeNull();
  },
);
