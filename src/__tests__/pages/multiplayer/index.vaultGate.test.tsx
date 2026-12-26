import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import mitt from 'next/dist/shared/lib/mitt';
import React from 'react';

import type { IPlayerToken } from '@/types/multiplayer/Player';

import { CreateMultiplayerMatchBodySchema } from '@/lib/api/securitySchemas';
import {
  NEW_MATCH_DRAFT,
  updateMatchDraft,
} from '@/lib/multiplayer/client/matchDraft';
import { protectIdentity } from '@/stores/__tests__/identity.test-helpers';

const events = mitt();
const router = { push: jest.fn(async (_path: string) => true), events };
jest.mock('next/router', () => ({ useRouter: () => router }));
jest.mock('@/components/multiplayer/AwayGames', () => ({
  AwayGames: () => <div data-testid="away-games" />,
}));
jest.mock('@/components/multiplayer/CreateMatchForm', () => ({
  CreateMatchForm: ({
    onSubmit,
    defaultName,
  }: {
    onSubmit: () => void;
    defaultName?: string;
  }) => (
    <button data-name={defaultName} onClick={onSubmit}>
      Submit Form
    </button>
  ),
}));
jest.mock('@/components/multiplayer/JoinMatchForm', () => ({
  JoinMatchForm: ({ onSubmit }: { onSubmit: (code: string) => void }) => (
    <button onClick={() => onSubmit(mockCode)}>Submit Code</button>
  ),
}));
jest.mock('@/components/multiplayer/MatchBrowser', () => ({
  MatchBrowser: () => <div data-testid="match-browser" />,
}));
jest.mock('@/components/multiplayer/MatchHistory', () => ({
  MatchHistory: () => <div data-testid="match-history" />,
}));
jest.mock('@/types/multiplayer/Player', () => ({
  ...jest.requireActual<object>('@/types/multiplayer/Player'),
  decodeTokenFromWire: jest.fn(),
}));

import { readMultiplayerToken } from '@/pages-modules/multiplayer/multiplayerAuthTokenStore';
import MultiplayerHubPage from '@/pages/multiplayer/index';
import { useIdentityStore } from '@/stores/useIdentityStore';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

let mockCode = 'ROOM02';
const LOBBY = '/multiplayer/lobby/ROOM02';
const GIVEN_UP = { cancelled: true };

describe('MultiplayerHubPage without a password', () => {
  const PUBLIC = { displayName: 'den-pc', publicKey: 'cA', friendCode: 'A' };
  /** What the server answers, by method and address. */
  let answers: Record<string, readonly [number, object]>;
  const asked: string[] = [];
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    asked.length = 0;
    useIdentityStore.setState(useIdentityStore.getInitialState(), true);
    jest
      .mocked(decodeTokenFromWire)
      .mockReturnValue({ playerId: 'p1' } as IPlayerToken);
    answers = {
      'GET /api/vault/identity': [
        200,
        {
          hasIdentity: false,
          publicIdentity: null,
          hasPassword: false,
          suggestedName: 'den-pc',
        },
      ],
      'POST /api/vault/identity': [201, { publicIdentity: PUBLIC }],
      'PATCH /api/vault/identity': [200, { success: true }],
      'POST /api/multiplayer/auth/token': [
        200,
        { token: 'wire', playerId: 'p1', displayName: 'den-pc' },
      ],
    };
    globalThis.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      const request = `${init?.method ?? 'GET'} ${url}`;
      asked.push(request);
      const [status, body] = answers[request] ?? [404, {}];
      return { ok: status < 400, status, json: async () => body };
    }) as unknown as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('makes the identity, signs in by itself and shows the name', async () => {
    render(<MultiplayerHubPage />);

    expect(await screen.findByTestId('match-history')).toBeInTheDocument();
    expect(asked).toEqual([
      'GET /api/vault/identity',
      'POST /api/vault/identity',
      'POST /api/multiplayer/auth/token',
    ]);
    expect(screen.queryByLabelText('Vault Password')).toBeNull();
    expect(screen.getByTestId('device-name')).toHaveTextContent(
      'You play as den-pc.',
    );
  });

  it('ignores the first sign-in if it arrives after a rename', async () => {
    const real = global.fetch;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let mints = 0;
    global.fetch = jest.fn(async (...args: Parameters<typeof fetch>) => {
      const response = await real(...args);
      if (args[0] === '/api/multiplayer/auth/token' && ++mints === 1)
        await pending;
      return response;
    }) as typeof fetch;
    render(<MultiplayerHubPage />);
    await waitFor(() => expect(mints).toBe(1));
    answers['GET /api/vault/identity'] = [
      200,
      {
        hasIdentity: true,
        publicIdentity: { ...PUBLIC, displayName: 'Rook' },
        hasPassword: false,
      },
    ];
    answers['POST /api/multiplayer/auth/token'] = [
      200,
      { token: 'new', playerId: 'p1', displayName: 'Rook' },
    ];
    fireEvent.click(screen.getByRole('button', { name: 'Change Name' }));
    fireEvent.change(screen.getByLabelText('Name on This Device'), {
      target: { value: 'Rook' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));
    await waitFor(() =>
      expect(screen.getByTestId('device-name')).toHaveTextContent('Rook'),
    );
    await act(async () => {
      release();
    });
    await screen.findByTestId('match-history');
    expect(screen.getByText('Submit Form')).toHaveAttribute(
      'data-name',
      'Rook',
    );
    expect(mints).toBe(2);
  });

  it.each(['sign-in', 'invite'])(
    'uses the renamed player when Join is waiting for the %s',
    async (delay) => {
      const real = global.fetch;
      const first = answers['POST /api/multiplayer/auth/token'];
      answers['GET /api/vault/identity'] = [
        200,
        { hasIdentity: true, publicIdentity: PUBLIC, hasPassword: false },
      ];
      answers['POST /api/multiplayer/auth/token'] = [
        503,
        { error: 'Service unavailable' },
      ];
      const invite = '/api/multiplayer/invites/ROOM02';
      answers['GET ' + invite] = [200, { matchId: 'match-a' }];
      const delayed =
        delay === 'sign-in' ? '/api/multiplayer/auth/token' : invite;
      const requests: RequestInit[] = [];
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      let waiting = false;
      global.fetch = jest.fn(async (...args: Parameters<typeof fetch>) => {
        const response = await real(...args);
        if (args[0] === invite) requests.push(args[1] ?? {});
        if (response.ok && args[0] === delayed && !waiting) {
          waiting = true;
          await pending;
        }
        return response;
      }) as typeof fetch;
      window.sessionStorage.clear();
      render(<MultiplayerHubPage />);
      await screen.findByText(/Service unavailable/);
      answers['POST /api/multiplayer/auth/token'] = first;
      fireEvent.click(screen.getByText('Submit Code'));
      await waitFor(() => expect(waiting).toBe(true));
      answers['GET /api/vault/identity'] = [
        200,
        {
          hasIdentity: true,
          publicIdentity: { ...PUBLIC, displayName: 'Rook' },
          hasPassword: false,
        },
      ];
      answers['POST /api/multiplayer/auth/token'] = [
        200,
        { token: 'new', playerId: 'p1', displayName: 'Rook' },
      ];
      fireEvent.click(screen.getByRole('button', { name: 'Change Name' }));
      fireEvent.change(screen.getByLabelText('Name on This Device'), {
        target: { value: 'Rook' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));
      await waitFor(() =>
        expect(screen.getByText('Submit Form')).toHaveAttribute(
          'data-name',
          'Rook',
        ),
      );
      await act(async () => {
        release();
      });
      expect(screen.getByText('Submit Form')).toHaveAttribute(
        'data-name',
        'Rook',
      );
      if (delay === 'sign-in')
        expect(requests[0]?.headers).toEqual({ Authorization: 'Bearer new' });
      expect(readMultiplayerToken('ROOM02')?.state).toMatchObject({
        displayName: 'Rook',
        wireToken: 'new',
      });
      window.sessionStorage.clear();
    },
  );

  describe('a rename while creating a hidden match', () => {
    const create = 'POST /api/multiplayer/matches';
    const signIn = 'POST /api/multiplayer/auth/token';
    const renamed = { token: 'new', playerId: 'p1', displayName: 'Rook' };
    const creates = () => asked.filter((request) => request === create);

    beforeEach(() => {
      router.push.mockClear();
      window.sessionStorage.clear();
      updateMatchDraft({ ...NEW_MATCH_DRAFT, hiddenInformation: 'identified' });
      answers[create] = [201, { roomCode: 'ROOM02', matchId: 'match-a' }];
    });
    afterEach(() => {
      mockCode = 'ROOM02';
      act(() => updateMatchDraft({ hiddenInformation: undefined }));
      window.sessionStorage.clear();
    });

    async function startBoth(refuseSignIn = false) {
      render(<MultiplayerHubPage />);
      await screen.findByTestId('match-history');
      const post = Promise.withResolvers<void>();
      const token = Promise.withResolvers<void>();
      const real = global.fetch;
      global.fetch = jest.fn(async (...args: Parameters<typeof fetch>) => {
        const response = await real(...args);
        if (args[0] === '/api/multiplayer/matches') await post.promise;
        if (args[0] === '/api/multiplayer/auth/token') await token.promise;
        return response;
      }) as typeof fetch;
      fireEvent.click(screen.getByText('Submit Form'));
      await waitFor(() => expect(creates()).toHaveLength(1));
      answers['GET /api/vault/identity'] = [
        200,
        {
          hasIdentity: true,
          publicIdentity: { ...PUBLIC, displayName: 'Rook' },
          hasPassword: false,
        },
      ];
      answers[signIn] = refuseSignIn
        ? [503, { error: 'Service unavailable' }]
        : [200, renamed];
      fireEvent.click(screen.getByRole('button', { name: 'Change Name' }));
      fireEvent.change(screen.getByLabelText('Name on This Device'), {
        target: { value: 'Rook' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));
      await waitFor(() =>
        expect(asked.filter((request) => request === signIn)).toHaveLength(2),
      );
      return { post, token };
    }

    it.each(['post', 'token'] as const)(
      'opens the created lobby once as the renamed player when the %s arrives first',
      async (first) => {
        const requests = await startBoth();
        await act(async () => requests[first].resolve());
        expect(router.push).not.toHaveBeenCalled();
        if (first === 'post') {
          expect(screen.getByText(/ROOM02/)).toBeVisible();
          expect(screen.queryByText('Submit Form')).toBeNull();
          expect(
            screen.queryByRole('button', { name: 'Open Lobby' }),
          ).toBeNull();
        }
        await act(async () =>
          requests[first === 'post' ? 'token' : 'post'].resolve(),
        );
        expect(router.push).toHaveBeenCalledTimes(1);
        expect(router.push).toHaveBeenCalledWith(LOBBY);
        expect(readMultiplayerToken('ROOM02')?.state).toMatchObject({
          displayName: 'Rook',
          wireToken: 'new',
        });
        expect(creates()).toHaveLength(1);
      },
    );

    it.each([200, 404])(
      'respects a later Join when sign-in recovers and the invite returns %i',
      async (status) => {
        const { post, token } = await startBoth(true);
        await act(async () => post.resolve());
        await act(async () => token.resolve());
        await screen.findByText(/Service unavailable/);
        answers[signIn] = [200, renamed];
        mockCode = 'ROOM03';
        answers['GET /api/multiplayer/invites/ROOM03'] = [
          status,
          { matchId: 'match-b' },
        ];
        await act(async () => fireEvent.click(screen.getByText('Submit Code')));
        expect(router.push.mock.calls).toEqual(
          status === 200 ? [['/multiplayer/lobby/ROOM03']] : [],
        );
        expect(readMultiplayerToken('ROOM02')).toBeNull();
        expect(screen.getByText(/ROOM02/)).toBeVisible();
        if (status === 404) {
          await act(async () =>
            fireEvent.click(screen.getByRole('button', { name: 'Open Lobby' })),
          );
          expect(router.push.mock.calls).toEqual([[LOBBY]]);
        }
        expect(creates()).toHaveLength(1);
      },
    );

    it('keeps Create pending through a failed Join and only opens the late room on request', async () => {
      const { post, token } = await startBoth(true);
      await act(async () => token.resolve());
      await screen.findByText(/Service unavailable/);
      answers[signIn] = [200, renamed];
      mockCode = 'ROOM03';
      await act(async () => fireEvent.click(screen.getByText('Submit Code')));
      expect(asked).toContain('GET /api/multiplayer/invites/ROOM03');
      fireEvent.click(screen.getByText('Submit Form'));
      await act(async () => post.resolve());
      expect(creates()).toHaveLength(1);
      expect(router.push).not.toHaveBeenCalled();
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'Open Lobby' })),
      );
      expect(router.push.mock.calls).toEqual([[LOBBY]]);
    });

    it('ignores an outstanding invite after Open Lobby becomes the latest choice', async () => {
      const { post, token } = await startBoth(true);
      await act(async () => post.resolve());
      await act(async () => token.resolve());
      await screen.findByText(/Service unavailable/);
      answers[signIn] = [200, renamed];
      mockCode = 'ROOM03';
      const invite = '/api/multiplayer/invites/ROOM03';
      answers['GET ' + invite] = [200, { matchId: 'match-b' }];
      const pending = Promise.withResolvers<void>();
      const real = global.fetch;
      global.fetch = jest.fn(async (...args: Parameters<typeof fetch>) => {
        const response = await real(...args);
        if (args[0] === invite) await pending.promise;
        return response;
      }) as typeof fetch;
      await act(async () => fireEvent.click(screen.getByText('Submit Code')));
      expect(asked).toContain('GET ' + invite);
      expect(router.push).not.toHaveBeenCalled();
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'Open Lobby' })),
      );
      await act(async () => pending.resolve());
      expect(router.push.mock.calls).toEqual([[LOBBY]]);
      expect(readMultiplayerToken('ROOM03')).toBeNull();
    });

    it('retries sign-in and navigation without creating another match', async () => {
      const { post, token } = await startBoth(true);
      await act(async () => post.resolve());
      await act(async () => token.resolve());
      await screen.findByText(/Service unavailable/);
      expect(router.push).not.toHaveBeenCalled();
      expect(screen.queryByText('Submit Form')).toBeNull();
      expect(screen.getByText(/ROOM02/)).toBeVisible();
      const open = () =>
        fireEvent.click(screen.getByRole('button', { name: 'Open Lobby' }));
      await act(async () => open());
      expect(router.push).not.toHaveBeenCalled();
      answers[signIn] = [200, renamed];
      router.push.mockRejectedValueOnce(new Error('Navigation failed'));
      await act(async () => open());
      await screen.findByText(/Navigation failed/);
      await act(async () => open());
      expect(router.push.mock.calls).toEqual([[LOBBY], [LOBBY]]);
      expect(creates()).toHaveLength(1);
      expect(readMultiplayerToken('ROOM02')?.state.wireToken).toBe('new');
    });
  });

  it('refreshes a cached password prompt on focus after removal elsewhere', async () => {
    protectIdentity();
    answers['GET /api/vault/identity'] = [
      200,
      { hasIdentity: true, publicIdentity: PUBLIC, hasPassword: false },
    ];
    render(<MultiplayerHubPage />);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(screen.queryByLabelText('Vault Password')).toBeNull();
    await screen.findByTestId('match-history');
    expect(asked).toEqual([
      'GET /api/vault/identity',
      'POST /api/multiplayer/auth/token',
    ]);
  });
  it('keeps renaming secondary and cancels without submitting a new name', async () => {
    render(<MultiplayerHubPage />);
    await screen.findByTestId('match-history');
    asked.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Change Name' }));
    fireEvent.change(screen.getByLabelText('Name on This Device'), {
      target: { value: 'Discard this name' },
    });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveAttribute('type', 'button');
    const save = screen.getByRole('button', { name: 'Save Name' });
    expect(save).toHaveAttribute('type', 'submit');
    expect(save).not.toHaveClass('bg-accent');
    fireEvent.click(cancel);
    expect(screen.getByRole('button', { name: 'Change Name' })).toHaveFocus();
    expect(asked).toEqual([]);
  });

  it('signs in again under a new name', async () => {
    render(<MultiplayerHubPage />);
    await screen.findByTestId('match-history');
    asked.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Change Name' }));
    fireEvent.change(screen.getByLabelText('Name on This Device'), {
      target: { value: ' Rook ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));

    await waitFor(() =>
      expect(screen.getByTestId('device-name')).toHaveTextContent(
        'You play as Rook.',
      ),
    );
    await screen.findByTestId('match-history');
    expect(asked[0]).toBe('PATCH /api/vault/identity');
    expect(asked).toContain('POST /api/multiplayer/auth/token');
    expect(screen.getByRole('button', { name: 'Change Name' })).toHaveFocus();
  });

  it('leads to Settings where other computers reach MekStation and no password is set', async () => {
    answers['GET /api/vault/identity'] = [
      200,
      { hasIdentity: false, publicIdentity: null, needsPassword: true },
    ];
    render(<MultiplayerHubPage />);
    expect(
      await screen.findByText(/Other computers can reach this MekStation/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Settings' })).toHaveAttribute(
      'href',
      '/settings#vault',
    );
    expect(screen.queryByLabelText('Vault Password')).toBeNull();
    expect(asked).toEqual(['GET /api/vault/identity']);
  });

  it('says why it could not sign in; the next step tries again', async () => {
    const good = answers['POST /api/multiplayer/auth/token'];
    answers['POST /api/multiplayer/auth/token'] = [500, {}];
    render(<MultiplayerHubPage />);
    expect(
      await screen.findByText(/You could not be signed in/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Vault Password')).toBeNull();

    if (good) answers['POST /api/multiplayer/auth/token'] = good;
    router.push.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Submit Form' }));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith('/multiplayer/create'),
    );
    expect(screen.queryByText(/You could not be signed in/)).toBeNull();
  });
});

describe('MultiplayerHubPage vault gate', () => {
  const realFetch = globalThis.fetch;
  beforeEach(() => {
    protectIdentity();
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    jest.restoreAllMocks();
  });
  it('asks for the password of a protected identity and says why', () => {
    render(<MultiplayerHubPage />);

    // Match history is the player's own, so it waits for the sign-in.
    expect(screen.queryByTestId('match-history')).toBeNull();
    expect(screen.getByLabelText('Vault Password')).toHaveAccessibleDescription(
      'Your vault password shows the other players that it is you. Once it is typed, joining or creating a match also signs you in. You can take it off in Settings .',
    );
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings#vault',
    );
  });

  const signIn = (status: number, body: object) => {
    const fetchMock = jest.fn(async () => ({
      ok: status < 400,
      status,
      json: async () => body,
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    render(<MultiplayerHubPage />);
    fireEvent.change(screen.getByLabelText('Vault Password'), {
      target: { value: 'a password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    return fetchMock;
  };

  it('offers Sign In only once a password is typed', () => {
    render(<MultiplayerHubPage />);
    const button = screen.getByRole('button', { name: 'Sign In' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Vault Password'), {
      target: { value: 'a password' },
    });
    expect(button).toBeEnabled();
  });

  it('takes no space once the player is signed in', async () => {
    jest
      .mocked(decodeTokenFromWire)
      .mockReturnValue({ playerId: 'p1' } as IPlayerToken);
    const fetchMock = signIn(200, {
      token: 'wire',
      playerId: 'p1',
      displayName: 'Hana',
    });

    await waitFor(() =>
      expect(screen.queryByLabelText('Vault Password')).toBeNull(),
    );
    expect(screen.queryByRole('heading', { name: 'Sign In' })).toBeNull();
    expect(screen.getByTestId('match-history')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('creates a match with hidden information without naming a unit', async () => {
    jest
      .mocked(decodeTokenFromWire)
      .mockReturnValue({ playerId: 'p1' } as IPlayerToken);
    updateMatchDraft({ ...NEW_MATCH_DRAFT, hiddenInformation: 'identified' });
    const fetchMock = signIn(200, {
      token: 'wire',
      playerId: 'p1',
      displayName: 'Hana',
      meta: { roomCode: 'ROOM01' },
    });
    await waitFor(() =>
      expect(screen.queryByLabelText('Vault Password')).toBeNull(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Submit Form' }));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith('/multiplayer/lobby/ROOM01'),
    );
    const [url, init] = (
      fetchMock.mock.calls as unknown as [string, RequestInit][]
    )[1];
    expect(url).toBe('/api/multiplayer/matches');
    const body = CreateMultiplayerMatchBodySchema.parse(
      JSON.parse(String(init.body)),
    );
    expect(body.config).toMatchObject({
      fogOfWar: true,
      fogDetail: 'identified',
    });
    expect(body.unitBootstrap).toBeUndefined();
    act(() => updateMatchDraft({ hiddenInformation: undefined }));
  });

  it.each([
    ['keeps the sign-in for a lobby that opens', undefined, true, LOBBY],
    ['keeps it when Next.js loads the app again there', {}, true, LOBBY],
    ['drops it when the player turns elsewhere', GIVEN_UP, false, LOBBY],
    ['keeps it when another page is given up for it', GIVEN_UP, true, '/units'],
  ])('%s', async (_, error, kept, path) => {
    jest
      .mocked(decodeTokenFromWire)
      .mockReturnValue({ playerId: 'p1' } as IPlayerToken);
    signIn(200, {
      token: 'wire',
      playerId: 'p1',
      displayName: 'Hana',
      matchId: 'match-2',
    });
    await waitFor(() =>
      expect(screen.queryByLabelText('Vault Password')).toBeNull(),
    );
    let keptAtOpening: ReturnType<typeof readMultiplayerToken> = null;
    router.push.mockImplementationOnce(async () => {
      keptAtOpening = readMultiplayerToken('ROOM02');
      if (error) events.emit('routeChangeError', error, path);
      return !error;
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Code' }));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith('/multiplayer/lobby/ROOM02'),
    );
    expect(keptAtOpening).toMatchObject({
      state: { wireToken: 'wire', displayName: 'Hana' },
      matchId: null,
    });
    await waitFor(() =>
      expect(readMultiplayerToken('ROOM02') !== null).toBe(kept),
    );
    sessionStorage.clear();
  });

  it.each([
    ['ROOM02', 1],
    ['ROOM03', 2],
  ])(
    'keeps the sign-in for %s, pressed while ROOM02 opens',
    async (second, openings) => {
      jest
        .mocked(decodeTokenFromWire)
        .mockReturnValue({ playerId: 'p1' } as IPlayerToken);
      signIn(200, {
        token: 'wire',
        playerId: 'p1',
        displayName: 'Hana',
        matchId: 'match-2',
      });
      await waitFor(() =>
        expect(screen.queryByLabelText('Vault Password')).toBeNull(),
      );
      // As Next.js does it: a new page change cancels the one under way.
      let cancel: (() => void) | undefined;
      router.push.mockClear();
      router.push.mockImplementation((path: string) => {
        cancel?.();
        return new Promise((resolve) => {
          cancel = () => {
            events.emit('routeChangeError', GIVEN_UP, path);
            resolve(false);
          };
        });
      });
      const join = async (code: string): Promise<void> => {
        mockCode = code;
        const button = screen.getByRole('button', { name: 'Submit Code' });
        await act(async () => {
          fireEvent.click(button);
        });
      };
      await join('ROOM02');
      await join(second);
      await waitFor(() => expect(router.push).toHaveBeenCalledTimes(openings));
      expect(readMultiplayerToken(second)).not.toBeNull();
      if (second !== 'ROOM02')
        expect(readMultiplayerToken('ROOM02')).toBeNull();
      router.push.mockReset();
      sessionStorage.clear();
    },
  );

  it('names a wrong password at its field and returns there', async () => {
    signIn(401, { error: 'Wrong password' });

    const field = screen.getByLabelText('Vault Password');
    await waitFor(() => expect(field).toBeInvalid());
    expect(field).toHaveAccessibleDescription(/Wrong password/);
    expect(field).toHaveFocus();
  });
});
