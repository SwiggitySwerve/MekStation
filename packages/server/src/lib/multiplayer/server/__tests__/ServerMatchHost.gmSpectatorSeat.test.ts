/**
 * Fix to #3040's spectator detach: the co-op campaign GM sits in a
 * `kind: 'spectator'` seat (`hostSeatKind: 'spectator'`), and membership is
 * derived from owned seats. Releasing that seat when the GM's last socket
 * drops left the GM unable to rejoin an active match. Only seats a viewer
 * registered through REST spectate are released.
 */

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { MatchSeatMembershipSource } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { type IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { defaultSeatsWithSpectatorHost } from '@/types/multiplayer/Lobby';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { socket } from './sequencedHost.test-helpers';

const MATCH_ID = 'match-gm-spectator-seat';
const AT = '2026-11-09T00:00:00.000Z';
const CAMPAIGN_ID = 'camp-gm-seat';

/** A co-op campaign match: GM in `spectator-1`, two playing seats, optional viewer. */
async function makeCoopMatch(
  status: IMatchMeta['status'],
  options: { readonly viewer?: boolean } = {},
) {
  const store = new InMemoryMatchStore({ quiet: true });
  let seats = defaultSeatsWithSpectatorHost('1v1').map((seat) => {
    if (seat.slotId === 'alpha-1') {
      return { ...seat, occupant: { playerId: 'pid_p1', displayName: 'P1' } };
    }
    if (seat.slotId === 'bravo-1') {
      return { ...seat, occupant: { playerId: 'pid_p2', displayName: 'P2' } };
    }
    if (seat.kind === 'spectator') {
      return { ...seat, occupant: { playerId: 'pid_gm', displayName: 'GM' } };
    }
    return seat;
  });
  if (options.viewer === true) {
    seats = addSpectatorSeat(seats, {
      playerId: 'pid_viewer',
      displayName: 'Viewer',
    });
  }
  await store.createMatch({
    matchId: MATCH_ID,
    hostPlayerId: 'pid_gm',
    playerIds: ['pid_gm', 'pid_p1', 'pid_p2'],
    sideAssignments: [
      { playerId: 'pid_p1', side: 'player' },
      { playerId: 'pid_p2', side: 'opponent' },
    ],
    status,
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 5 },
    layout: '1v1',
    seats,
    coopCampaign: {
      campaignId: CAMPAIGN_ID,
      state: createEmptyCampaignState(CAMPAIGN_ID),
    },
    ...(status === 'lobby' ? { roomCode: 'GMSEAT' } : {}),
  });
  store.bindCampaignSessionParticipant({
    campaignId: CAMPAIGN_ID,
    sessionId: MATCH_ID,
    participantId: 'pid_gm',
    seat: 'gm',
    boundAt: AT,
  });
  const host = ServerMatchHost.create(MATCH_ID, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(1),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [],
  });
  await Promise.resolve();
  await Promise.resolve();
  return { host, store, members: new MatchSeatMembershipSource(store) };
}

const occupants = async (store: InMemoryMatchStore) =>
  ((await store.getMatchMeta(MATCH_ID)).seats ?? [])
    .filter((seat) => seat.kind === 'spectator')
    .map((seat) => seat.occupant?.playerId)
    .sort();

describe('a co-op GM in the spectator seat survives its last socket detaching', () => {
  it('keeps the seat and membership in an active match', async () => {
    const { host, store, members } = await makeCoopMatch('active');
    const live = socket();
    expect(await host.admitSocket(live, 'pid_gm')).not.toBeNull();

    host.detachSocket(live);
    await host.whenIdle();

    expect(await occupants(store)).toEqual(['pid_gm']);
    expect(await members.lookupMembership('pid_gm', MATCH_ID)).not.toBeNull();
    // ...so the GM can bind again.
    expect(await host.admitSocket(socket(), 'pid_gm')).not.toBeNull();
    await host.closeMatch();
  });

  it('keeps the seat and membership in a lobby match', async () => {
    const { host, store, members } = await makeCoopMatch('lobby');
    const live = socket();
    await host.admitSocket(live, 'pid_gm');

    host.detachSocket(live);
    await host.whenIdle();

    expect(await occupants(store)).toEqual(['pid_gm']);
    expect(await members.lookupMembership('pid_gm', MATCH_ID)).not.toBeNull();
    await host.closeMatch();
  });

  it('is exempt only from automatic cleanup: once the match is completed the next detach releases the GM seat', async () => {
    const { host, store } = await makeCoopMatch('active');
    const live = socket();
    await host.admitSocket(live, 'pid_gm');
    // Terminal cleanup: the match ends (what `closeMatch` and DELETE write)...
    await store.closeMatch(MATCH_ID);
    expect((await store.getMatchMeta(MATCH_ID)).status).toBe('completed');

    // ...so there is no live membership left to protect.
    host.detachSocket(live);
    await host.whenIdle();

    expect(await occupants(store)).toEqual([]);
    await host.closeMatch();
  });

  it('explicit close (the DELETE path) ends the GM access instead of being shielded by the seat', async () => {
    const { host, store } = await makeCoopMatch('active');
    const live = socket();
    await host.admitSocket(live, 'pid_gm');

    // DELETE /matches/:id -> registry.closeMatch -> host.closeMatch.
    await host.closeMatch();

    expect((await store.getMatchMeta(MATCH_ID)).status).toBe('completed');
    expect(live.sent).toContainEqual(
      expect.objectContaining({ kind: 'Close', reason: 'Match closed' }),
    );
    // A GM who binds after the close is told the match is gone.
    const late = socket();
    host.attachSocket(late, 'pid_gm');
    expect(late.sent).toContainEqual(
      expect.objectContaining({ kind: 'Close', code: 'UNKNOWN_MATCH' }),
    );
  });

  it('still releases a registered viewer beside the GM', async () => {
    const { host, store } = await makeCoopMatch('active', { viewer: true });
    const gmSocket = socket();
    const viewerSocket = socket();
    await host.admitSocket(gmSocket, 'pid_gm');
    await host.admitSocket(viewerSocket, 'pid_viewer');

    host.detachSocket(viewerSocket);
    await host.whenIdle();
    expect(await occupants(store)).toEqual(['pid_gm']);

    host.detachSocket(gmSocket);
    await host.whenIdle();
    expect(await occupants(store)).toEqual(['pid_gm']);
    await host.closeMatch();
  });
});

describe('a host who left their seat to run the battle', () => {
  it.each([
    ['lobby', true],
    ['active', false],
  ] as const)(
    'with every seat taken, in a match that is %s, is a member: %s',
    async (status, member) => {
      const { host, store, members } = await makeCoopMatch(status);
      const { seats = [] } = await store.getMatchMeta(MATCH_ID);
      await store.updateMatchMeta(MATCH_ID, {
        playerIds: ['pid_p1', 'pid_p2'],
        seats: seats.filter((seat) => seat.kind !== 'spectator'),
      });

      const found = await members.lookupMembership('pid_gm', MATCH_ID);
      expect(found !== null).toBe(member);
      expect(await members.lookupMembership('pid_other', MATCH_ID)).toBeNull();
      await host.closeMatch();
    },
  );
});
