import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { AUTHORITY_ONLY_EVENT_FIELDS } from '@/lib/multiplayer/server/projection/ViewerFrameProjector';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';

import {
  framesOf,
  MockWireSocket,
} from '../../__tests__/campaignGrantChannel.test-helpers';
import { makeSeatedHost } from './seatedDuel.test-helpers';

const SEATED_DUEL = {
  matchId: 'match-publication-join',
  status: 'lobby',
  roomCode: 'JOINPUB',
  seed: 13,
} as const;

describe('viewer publication SessionJoin', () => {
  it('replays the same store events the member would have received before adoption', async () => {
    const { host, store, matchId } = await makeSeatedHost(SEATED_DUEL);
    const socket = new MockWireSocket();
    expect(await host.admitSocket(socket, 'pid_guest')).not.toBeNull();
    socket.sent.length = 0;

    await host.handleSessionJoin(
      socket,
      'pid_guest',
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );

    const kinds = socket.sent.map((row) => row.kind);
    expect(kinds[0]).toBe('ReplayStart');
    expect(kinds).toContain('ReplayChunk');
    expect(kinds).toContain('ReplayEnd');

    const storeEvents = await store.getEvents(matchId, 0);
    const received: IGameEvent[] = [];
    for (const chunk of framesOf(socket, 'ReplayChunk')) {
      for (const event of chunk.events) {
        received.push(event as IGameEvent);
      }
    }
    // The publication boundary strips the server-only authority fields.
    expect(received).toEqual(
      storeEvents.map((event) =>
        Object.fromEntries(
          Object.entries(event).filter(
            ([key]) =>
              !(AUTHORITY_ONLY_EVENT_FIELDS as readonly string[]).includes(key),
          ),
        ),
      ),
    );
    const start = socket.sent[0];
    if (start?.kind === 'ReplayStart') {
      expect(start.totalEvents).toBe(storeEvents.length);
      expect(start.fromSeq).toBeUndefined();
    }
  });

  it('closes join without baseline or replay when viewer resolution fails', async () => {
    const { host } = await makeSeatedHost(SEATED_DUEL);
    const socket = new MockWireSocket();
    host.attachSocket(socket, 'pid_stranger');

    await host.handleSessionJoin(
      socket,
      'pid_stranger',
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );

    const kinds = socket.sent.map((row) => row.kind);
    expect(kinds).toEqual(['Close']);
    if (socket.sent[0]?.kind === 'Close') {
      // A stranger is an authorization REFUSAL, not a server fault
      // (PR 2/3 auth-vs-infra split).
      expect(socket.sent[0].code).toBe('AUTH_REJECTED');
    }
  });

  it('a broken membership store closes join with INTERNAL_ERROR, never an auth verdict', async () => {
    const { host, store } = await makeSeatedHost(SEATED_DUEL);
    const socket = new MockWireSocket();
    host.attachSocket(socket, 'pid_host');
    jest
      .spyOn(store, 'getMatchMeta')
      .mockRejectedValue(new Error('disk exploded'));
    await host.handleSessionJoin(
      socket,
      'pid_host',
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    expect(socket.sent).toHaveLength(1);
    const frame = socket.sent[0];
    expect(frame?.kind).toBe('Close');
    if (frame?.kind === 'Close') {
      expect(frame.code).toBe('INTERNAL_ERROR');
    }
  });
});
