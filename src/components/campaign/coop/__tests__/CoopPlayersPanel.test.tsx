/**
 * The host's Players list and Remove Player. The sync transport is the real
 * one; the server and the socket are faked at fetch and WebSocket.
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

import type { ICampaignSyncWebSocket } from '@/lib/campaign/coop/campaignSyncTransport';
import type { CoopParticipant } from '@/lib/campaign/coop/coopParticipants';

import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import { CoopPlayersPanel } from '../CoopPlayersPanel';

const MATCH_ID = 'match-players';
const GM: CoopParticipant = {
  participantId: 'pid_host',
  isGameMaster: true,
  displayName: null,
  connected: true,
};
const SAM: CoopParticipant = {
  participantId: 'pid_sam',
  isGameMaster: false,
  displayName: 'Sam',
  connected: true,
};
const UNNAMED: CoopParticipant = {
  participantId: 'pid_unnamed_player',
  isGameMaster: false,
  displayName: null,
  connected: false,
};

function installServer(host: CoopParticipant = GM) {
  let members = [host, SAM, UNNAMED];
  const calls: { url: string; auth?: string }[] = [];
  jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    calls.push({
      url: String(input),
      auth: (init?.headers as Record<string, string> | undefined)
        ?.Authorization,
    });
    return {
      ok: true,
      status: 200,
      json: async () => ({ campaignId: 'campaign-1', participants: members }),
    } as Response;
  });
  return {
    calls,
    drop: (participantId: string) => {
      members = members.filter(
        (member) => member.participantId !== participantId,
      );
    },
  };
}

/** The host's live campaign socket; `say` delivers a server frame. */
function connect() {
  const sent: { kind: string; intent?: Record<string, unknown> }[] = [];
  const socket: ICampaignSyncWebSocket = {
    readyState: 1,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: (data) => {
      sent.push(JSON.parse(data) as (typeof sent)[number]);
    },
    close: () => undefined,
  };
  connectCampaignSyncTransport({
    matchId: MATCH_ID,
    role: 'host',
    playerId: GM.participantId,
    wireToken: 'wire',
    socketFactory: () => socket,
  });
  return {
    /** The network drops the socket; the transport starts to retry. */
    lose: () => act(async () => socket.onclose?.({})),
    /** The retry opens a socket again. */
    reopen: () => act(async () => socket.onopen?.({})),
    /** The transport gives up for good. */
    close: () =>
      act(async () => getActiveCampaignSyncTransport(MATCH_ID)?.close()),
    intents: () =>
      sent.flatMap((message) =>
        message.kind === 'CampaignHostIntent' && message.intent
          ? [message.intent]
          : [],
      ),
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

/** The opening view the session answers a host's join with. */
const OPENING = {
  kind: 'CampaignSnapshot',
  event: {
    type: 'CampaignSnapshotPublished',
    sequence: -1,
    campaignId: 'campaign-1',
    ts: '2026-12-31T08:00:00.000Z',
    authorPlayerId: GM.participantId,
    scope: 'campaign',
    payload: { matchId: MATCH_ID, revision: 0 },
  },
};

const rowOf = (name: string): HTMLElement =>
  screen.getByText(name).closest('li')!;

async function openRemoval(name: string): Promise<HTMLElement> {
  await screen.findByText(name);
  fireEvent.click(
    within(rowOf(name)).getByRole('button', { name: 'Remove Player' }),
  );
  return screen.getByRole('dialog');
}

describe('the host players list', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    storeCoopCampaignToken({
      matchId: MATCH_ID,
      playerId: GM.participantId,
      wireToken: 'wire',
      displayName: 'Host',
    });
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    _resetCampaignSyncTransportsForTest();
  });

  it('names each player and never offers to remove the game master', async () => {
    const server = installServer();
    render(
      <CoopPlayersPanel
        coopSession={createHostCoopSession('ABC234', MATCH_ID)}
      />,
    );

    await screen.findByText('Sam');
    expect(server.calls[0]).toEqual({
      url: `/api/multiplayer/matches/${MATCH_ID}/participants`,
      auth: 'Bearer wire',
    });
    expect(screen.getByRole('heading', { name: 'Players' })).toBeVisible();
    expect(rowOf('You')).toHaveTextContent('Host');
    // Yellow is for a warning or the next step; being the host is neither.
    expect(within(rowOf('You')).getByText('Host')).not.toHaveClass(
      'text-accent',
    );
    expect(within(rowOf('You')).queryByRole('button')).toBeNull();
    expect(rowOf('Sam')).toHaveTextContent('Connected');
    expect(rowOf('Sam')).not.toHaveTextContent('Not Connected');
    // Sam joined first, so the player with no name is the second guest.
    expect(rowOf('Guest 2')).toHaveTextContent('Not Connected');
    expect(
      screen.getAllByRole('button', { name: 'Remove Player' }),
    ).toHaveLength(2);
  });

  it('keeps its place while the list has not come, but not without a sign-in', async () => {
    const answer = jest.spyOn(global, 'fetch');
    answer.mockReturnValue(new Promise(() => undefined));
    const panel = (
      <CoopPlayersPanel
        coopSession={createHostCoopSession('ABC234', MATCH_ID)}
      />
    );
    const { unmount } = render(panel);
    expect(screen.getByRole('heading', { name: 'Players' })).toBeVisible();
    expect(screen.getByText('Loading players…')).toBeVisible();
    expect(screen.queryByText(/Connected/)).toBeNull();
    unmount();

    answer.mockRestore();
    installServer();
    const shown = render(panel);
    await screen.findByText('Sam');
    expect(screen.queryByText('Loading players…')).toBeNull();
    shown.unmount();

    window.sessionStorage.clear();
    expect(render(panel).container).toBeEmptyDOMElement();
  });

  /** The list the server gives before this window has joined the session. */
  const early = { ...GM, displayName: 'Dana', connected: false };

  it('marks the host as you and shows them connected once the session answers this window', async () => {
    installServer(early);
    render(
      <CoopPlayersPanel
        coopSession={createHostCoopSession('ABC234', MATCH_ID)}
      />,
    );
    await screen.findByText('Dana (You)');
    expect(rowOf('Dana (You)')).toHaveTextContent('Not Connected');

    // The page opens the connection after this panel is on screen.
    const session = connect();
    await session.say({ kind: 'Heartbeat' });
    expect(rowOf('Dana (You)')).toHaveTextContent('Not Connected');
    await session.say(OPENING);
    expect(rowOf('Dana (You)')).not.toHaveTextContent('Not Connected');
    expect(rowOf('Dana (You)')).toHaveTextContent('Connected');
    // This window knows nothing about the other players.
    expect(rowOf('Guest 2')).toHaveTextContent('Not Connected');
  });

  it.each(['lose', 'close'] as const)(
    'shows the host as not connected again after %s',
    async (end) => {
      // The list was read while connected and cannot be read again now.
      installServer({ ...early, connected: true });
      const session = connect();
      render(
        <CoopPlayersPanel
          coopSession={createHostCoopSession('ABC234', MATCH_ID)}
        />,
      );
      await screen.findByText('Dana (You)');
      await session.say(OPENING);
      expect(rowOf('Dana (You)')).not.toHaveTextContent('Not Connected');

      await session[end]();
      expect(rowOf('Dana (You)')).toHaveTextContent('Not Connected');
      expect(rowOf('Sam')).not.toHaveTextContent('Not Connected');
    },
  );

  it('goes by the list again after a rejoin that brings no news', async () => {
    installServer({ ...early, connected: true });
    const session = connect();
    render(
      <CoopPlayersPanel
        coopSession={createHostCoopSession('ABC234', MATCH_ID)}
      />,
    );
    await screen.findByText('Dana (You)');
    await session.say(OPENING);
    await session.lose();
    expect(rowOf('Dana (You)')).toHaveTextContent('Not Connected');
    await session.reopen();
    expect(rowOf('Dana (You)')).not.toHaveTextContent('Not Connected');
  });

  it('removes a player only after the host confirms, then reads the list again', async () => {
    const server = installServer();
    const session = connect();
    render(
      <CoopPlayersPanel
        coopSession={createHostCoopSession('ABC234', MATCH_ID)}
      />,
    );

    const first = await openRemoval('Sam');
    expect(first).toHaveTextContent(
      'Sam stops receiving this campaign and is disconnected from any battle being fought. They cannot rejoin this session, even with the room code. To let them back in, end the session, host it again and send them the new room code.',
    );
    fireEvent.click(within(first).getByRole('button', { name: 'Keep Player' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(session.intents()).toEqual([]);

    const dialog = await openRemoval('Sam');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Remove Player' }),
    );
    expect(session.intents()).toEqual([
      {
        kind: 'RemoveParticipant',
        campaignId: 'campaign-1',
        intentId: expect.any(String),
        payload: { participantId: SAM.participantId },
      },
    ]);

    server.drop(SAM.participantId);
    await session.say({
      kind: 'IntentAck',
      intentId: session.intents()[0].intentId,
    });

    await waitFor(() => expect(screen.queryByText('Sam')).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the player and says so when the server refuses', async () => {
    installServer();
    const session = connect();
    render(
      <CoopPlayersPanel
        coopSession={createHostCoopSession('ABC234', MATCH_ID)}
      />,
    );

    const dialog = await openRemoval('Sam');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Remove Player' }),
    );
    await session.say({
      kind: 'Error',
      code: 'INVALID_INTENT',
      reason: 'host-only',
      intentId: session.intents()[0].intentId,
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The player could not be removed. Check the session connection and try again.',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getAllByText('Sam').length).toBeGreaterThan(0);
  });

  it('shows a guest nothing and asks the server nothing', () => {
    const server = installServer();
    const { container } = render(
      <CoopPlayersPanel
        coopSession={createGuestCoopSession(MATCH_ID, 'ABC234')}
      />,
    );

    expect(container).toBeEmptyDOMElement();
    expect(server.calls).toEqual([]);
  });
});
