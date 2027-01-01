/**
 * Ending a co-op session as the players see it: the host's End Session
 * button, where each player lands, and hosting the same campaign again.
 * The campaign store, the persistence store and the sync transport are the
 * real ones; the server and the socket are faked at fetch and WebSocket.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';
import { useStore } from 'zustand';

import type { ICampaignSyncWebSocket } from '@/lib/campaign/coop/campaignSyncTransport';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { toast } from '@/components/shared/Toast';
import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  readCoopCampaignToken,
  storeCoopCampaignToken,
  rememberHostedCoopMatch,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { _resetEndedCoopSessionsForTest } from '@/lib/campaign/coop/coopSessionEnded';
import {
  LocalSeatRequestError,
  mintCoopCredential,
} from '@/lib/campaign/coop/localSeatCredentialStore';
import {
  openIdentity,
  protectIdentity,
} from '@/stores/__tests__/identity.test-helpers';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  createGuestCoopSession,
  createHostCoopSession,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

import { CoopSessionControls } from '../CoopSessionControls';
import { CoopSessionEndedWatcher } from '../CoopSessionEndedWatcher';

const mockPush = jest.fn(async (_href: string) => true);
jest.mock('next/router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual('@/components/shared/Toast'),
  toast: jest.fn(),
}));

// The password door and its binding check want a real signed token.
jest.mock('@/lib/campaign/coop/localSeatCredentialStore', () => ({
  ...jest.requireActual('@/lib/campaign/coop/localSeatCredentialStore'),
  mintCoopCredential: jest.fn(),
  rememberCoopCredential: jest.fn(),
}));

const MATCH_ID = 'match-end';
const NEW_MATCH_ID = 'match-again';

function store() {
  return useCampaignStore().getState();
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

/** The campaigns row plus the match routes; records every request. */
function installServer(answers: { readonly deleteStatus?: number } = {}) {
  const calls: { method: string; url: string; auth?: string }[] = [];
  let record: SerializedCampaign | null = null;
  jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const method = init?.method ?? 'GET';
    const url = String(input);
    calls.push({
      method,
      url,
      auth: (init?.headers as Record<string, string> | undefined)
        ?.Authorization,
    });
    if (method === 'DELETE') {
      const status = answers.deleteStatus ?? 200;
      return jsonResponse(
        status,
        status === 200
          ? { ok: true }
          : { error: 'A battle from this session is still being fought.' },
      );
    }
    if (method === 'POST') {
      return jsonResponse(201, { matchId: NEW_MATCH_ID, roomCode: 'NEW234' });
    }
    if (method === 'PUT') {
      const body = JSON.parse(String(init?.body)) as {
        envelope: SerializedCampaign;
      };
      record = { ...body.envelope, version: (record?.version ?? 0) + 1 };
    }
    return record ? jsonResponse(200, record) : jsonResponse(404, {});
  });
  return { calls, record: () => record };
}

/** A live socket of this browser; `say` delivers a server frame. */
function connect(role: 'host' | 'guest') {
  const socket: ICampaignSyncWebSocket = {
    readyState: 1,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: () => undefined,
    close: () => undefined,
  };
  connectCampaignSyncTransport({
    matchId: MATCH_ID,
    role,
    playerId: `pid_${role}`,
    wireToken: 'wire',
    socketFactory: () => socket,
  });
  return {
    say: (message: object) =>
      act(async () => {
        socket.onmessage?.({
          data: JSON.stringify({
            matchId: MATCH_ID,
            ts: new Date().toISOString(),
            ...message,
          }),
        });
      }),
  };
}

const ENDED = {
  kind: 'Error',
  code: 'CAMPAIGN_SESSION_ENDED',
  reason: 'host-ended-session',
};

/** A host record is seeded on the browser that started its session. */
function seed(coopSession?: ICoopSession): string {
  if (coopSession?.mode === 'host') {
    rememberHostedCoopMatch(MATCH_ID, 'pid_host');
  }
  return store().createCampaign('Grey Company', 'mercenary', undefined, {
    coopSession,
  });
}

function signIn(playerId = 'pid_host'): void {
  storeCoopCampaignToken({
    matchId: MATCH_ID,
    playerId,
    wireToken: 'wire',
    displayName: playerId,
  });
}

function Page(): React.ReactElement {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  return (
    <>
      <CoopSessionEndedWatcher coopSession={campaign?.coopSession} />
      <CoopSessionControls coopSession={campaign?.coopSession} />
    </>
  );
}

const toasts = (): string =>
  jest
    .mocked(toast)
    .mock.calls.map((call) => call[0].message)
    .join('\n');

beforeEach(protectIdentity);

describe('ending a co-op session', () => {
  beforeEach(() => {
    resetCampaignStore();
    useCampaignPersistenceStore.getState().reset();
    window.localStorage.clear();
    window.sessionStorage.clear();
    _resetEndedCoopSessionsForTest();
    mockPush.mockClear();
    jest.mocked(toast).mockClear();
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    _resetCampaignSyncTransportsForTest();
  });

  it('lets the host end it after confirming, and keeps the campaign as their own', async () => {
    const server = installServer();
    const id = seed(createHostCoopSession('ABC234', MATCH_ID));
    signIn();
    render(<Page />);

    // Jest has no layout: the same gap above as below keeps the button off the panel before it.
    expect(screen.getByTestId('coop-session-controls')).toHaveClass('my-6');
    fireEvent.click(screen.getByRole('button', { name: 'End Session' }));
    expect(server.calls).toEqual([]);
    fireEvent.click(screen.getByTestId('end-coop-session-confirm'));

    await waitFor(() =>
      expect(server.record()?.body.coopSession).toBeUndefined(),
    );
    await waitFor(() => expect(store().campaign?.coopSession).toBeUndefined());
    expect(store().campaign?.id).toBe(id);
    expect(store().campaign?.name).toBe('Grey Company');
    expect(server.calls.filter((call) => call.method === 'DELETE')).toEqual([
      {
        method: 'DELETE',
        url: `/api/multiplayer/matches/${MATCH_ID}`,
        auth: 'Bearer wire',
      },
    ]);
    expect(server.record()?.version).toBeGreaterThan(0);
    expect(readCoopCampaignToken(MATCH_ID)).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
    expect(toasts()).toMatch(/session has ended/i);
  });

  it('changes nothing when the host backs out or the server refuses', async () => {
    const server = installServer({ deleteStatus: 409 });
    seed(createHostCoopSession('ABC234', MATCH_ID));
    signIn();
    render(<Page />);

    fireEvent.click(screen.getByRole('button', { name: 'End Session' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.calls).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'End Session' }));
    fireEvent.click(screen.getByTestId('end-coop-session-confirm'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /battle from this session is still being fought/i,
    );
    expect(store().campaign?.coopSession?.matchId).toBe(MATCH_ID);
  });

  it('signs a host without a password in by itself before the end', async () => {
    openIdentity();
    const server = installServer();
    seed(createHostCoopSession('ABC234', MATCH_ID));
    const mint = jest.mocked(mintCoopCredential);
    mint.mockResolvedValue({
      wireToken: 'fresh-wire',
      token: { playerId: 'pid_host' } as never,
      displayName: 'Host',
    });
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'End Session' }));
    expect(screen.queryByLabelText('Vault Password')).toBeNull();
    fireEvent.click(screen.getByTestId('end-coop-session-confirm'));

    await waitFor(() => expect(store().campaign?.coopSession).toBeUndefined());
    expect(mint).toHaveBeenCalledWith('primary', undefined);
    expect(server.calls.find((call) => call.method === 'DELETE')?.auth).toBe(
      'Bearer fresh-wire',
    );
  });

  it('asks a host whose sign-in is gone for the vault password first', async () => {
    const server = installServer();
    seed(createHostCoopSession('ABC234', MATCH_ID));
    const mint = jest.mocked(mintCoopCredential);
    mint.mockResolvedValue({
      wireToken: 'fresh-wire',
      token: { playerId: 'pid_host' } as never,
      displayName: 'Host',
    });
    render(<Page />);

    fireEvent.click(screen.getByRole('button', { name: 'End Session' }));
    fireEvent.change(screen.getByLabelText('Vault Password'), {
      target: { value: 'secret' },
    });
    fireEvent.click(screen.getByTestId('end-coop-session-confirm'));

    await waitFor(() => expect(store().campaign?.coopSession).toBeUndefined());
    expect(mint).toHaveBeenCalledWith('primary', 'secret');
    expect(server.calls.find((call) => call.method === 'DELETE')?.auth).toBe(
      'Bearer fresh-wire',
    );
  });

  it('signs a host without a sign-in in again, and only the host', async () => {
    installServer();
    seed(createHostCoopSession('ABC234', MATCH_ID));
    const mint = jest.mocked(mintCoopCredential);
    const answer = (playerId: string) => ({
      wireToken: 'fresh-wire',
      token: { playerId } as never,
      displayName: 'Host',
    });
    const onSignedIn = jest.fn();
    render(
      <CoopSessionControls
        coopSession={store().campaign?.coopSession}
        onSignedIn={onSignedIn}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sign In as Host' }));
    const submit = (): void => {
      fireEvent.change(screen.getByLabelText('Vault Password'), {
        target: { value: 'secret' },
      });
      fireEvent.click(screen.getByTestId('sign-in-coop-session-confirm'));
    };

    mint.mockResolvedValueOnce(answer('pid_other'));
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /started by another player/i,
    );
    expect(readCoopCampaignToken(MATCH_ID)).toBeNull();
    expect(onSignedIn).not.toHaveBeenCalled();

    mint.mockResolvedValueOnce(answer('pid_host'));
    submit();
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
    expect(readCoopCampaignToken(MATCH_ID)?.wireToken).toBe('fresh-wire');
    // The dialog covers the old page until the campaign is opened again.
    expect(screen.getByTestId('sign-in-coop-session-dialog')).toBeVisible();
  });

  it('names the missing sign-in, makes it the one loud step and keeps the end red and apart', () => {
    const server = installServer();
    seed(createHostCoopSession('ABC234', MATCH_ID));
    const { unmount } = render(<Page />);
    const controls = screen.getByTestId('coop-session-controls');
    const signInButton = screen.getByRole('button', {
      name: 'Sign In as Host',
    });
    const end = screen.getByRole('button', { name: 'End Session' });

    expect(controls).toHaveTextContent(
      'You are not signed in as the host here.You must sign in to save changes.',
    );
    expect(controls).not.toHaveTextContent(/\bsaved\b|\blost\b/i);
    expect(signInButton).toHaveClass('bg-accent');
    // Red without a frame: neither a second loud button nor a Cancel.
    expect(end).toHaveClass('text-danger', 'border-transparent!');
    expect(end).not.toHaveClass('bg-accent');
    // Signing in stands in the notice; the end is after it, on its own line.
    const notice = within(controls).getByRole('status');
    expect(notice).toHaveClass('w-full');
    expect(notice).toContainElement(signInButton);
    expect(notice).not.toContainElement(end);
    expect(notice.nextElementSibling).toBe(end);

    // Still a question first.
    fireEvent.click(end);
    expect(screen.getByTestId('end-coop-session-dialog')).toBeVisible();
    expect(server.calls).toEqual([]);
    unmount();

    signIn();
    render(<Page />);
    expect(
      screen.queryByRole('button', { name: 'Sign In as Host' }),
    ).toBeNull();
    expect(screen.getByRole('button', { name: 'End Session' })).toHaveClass(
      'text-danger',
    );
  });

  it('offers the password field when the server says the sign-in ran out', async () => {
    installServer({ deleteStatus: 401 });
    seed(createHostCoopSession('ABC234', MATCH_ID));
    signIn();
    render(<Page />);

    fireEvent.click(screen.getByRole('button', { name: 'End Session' }));
    expect(screen.queryByLabelText('Vault Password')).toBeNull();
    fireEvent.click(screen.getByTestId('end-coop-session-confirm'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /sign-in has run out/i,
    );
    expect(screen.getByLabelText('Vault Password')).toBeEnabled();
    expect(store().campaign?.coopSession?.matchId).toBe(MATCH_ID);
  });

  it('tells a guest and takes them to the campaign list', async () => {
    installServer();
    seed(createGuestCoopSession(MATCH_ID, 'ABC234'));
    signIn('pid_guest');
    render(<Page />);
    expect(screen.queryByRole('button', { name: 'End Session' })).toBeNull();
    const socket = connect('guest');

    await socket.say(ENDED);

    expect(mockPush).toHaveBeenCalledWith('/gameplay/campaigns');
    await waitFor(() => expect(store().campaign).toBeNull());
    expect(readCoopCampaignToken(MATCH_ID)).toBeNull();
    expect(toasts()).toMatch(/host ended this co-op session/i);
  });

  it('leaves a guest where they are on any other server error', async () => {
    installServer();
    seed(createGuestCoopSession(MATCH_ID, 'ABC234'));
    render(<Page />);
    const socket = connect('guest');

    await socket.say({ ...ENDED, code: 'CAMPAIGN_NOT_CONVERGED' });

    expect(mockPush).not.toHaveBeenCalled();
    expect(store().campaign).not.toBeNull();
  });

  it('frees a host window that still thinks an ended session is open', async () => {
    const server = installServer();
    seed(createHostCoopSession('ABC234', MATCH_ID));
    const socket = connect('host');
    await socket.say(ENDED);

    render(<Page />);

    await waitFor(() => expect(store().campaign?.coopSession).toBeUndefined());
    await waitFor(() => expect(server.record()).not.toBeNull());
    expect(server.record()?.body.coopSession).toBeUndefined();
  });

  it('hosts the same campaign again from its dashboard', async () => {
    const server = installServer();
    const id = seed();
    jest.mocked(mintCoopCredential).mockResolvedValue({
      wireToken: 'fresh-wire',
      token: { playerId: 'pid_host' } as never,
      displayName: 'Host',
    });
    render(<Page />);

    fireEvent.click(screen.getByRole('button', { name: 'Host Co-op Session' }));
    fireEvent.change(screen.getByLabelText('Vault Password'), {
      target: { value: 'secret' },
    });
    fireEvent.click(screen.getByTestId('host-coop-session-confirm'));

    await waitFor(() =>
      expect(server.record()?.body.coopSession).toEqual({
        mode: 'host',
        roomCode: 'NEW234',
        matchId: NEW_MATCH_ID,
      }),
    );
    expect(store().campaign?.id).toBe(id);
    expect(store().campaign?.name).toBe('Grey Company');
    expect(readCoopCampaignToken(NEW_MATCH_ID)?.wireToken).toBe('fresh-wire');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays a single-player campaign when hosting is refused', async () => {
    installServer();
    seed();
    jest
      .mocked(mintCoopCredential)
      .mockRejectedValue(new LocalSeatRequestError(401, 'OPERATOR_DENIED'));
    render(<Page />);

    fireEvent.click(screen.getByRole('button', { name: 'Host Co-op Session' }));
    fireEvent.change(screen.getByLabelText('Vault Password'), {
      target: { value: 'wrong' },
    });
    fireEvent.click(screen.getByTestId('host-coop-session-confirm'));

    expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement();
    expect(store().campaign?.coopSession).toBeUndefined();
  });
});
