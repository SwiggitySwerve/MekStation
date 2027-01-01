/**
 * An HTTP command on a shared campaign that no host in memory holds: its
 * session is open and waits for its game master, or it has ended. The game
 * master goes on alone. A player waits for them, and an ended session gives
 * nobody a seat. Real SQLite on a temp file, the live command route, the
 * shared registry and a match store.
 */

import { setTimeout as pause } from 'node:timers/promises';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { GmArbitrationMode } from '@/types/campaign/CoopCampaign';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { InMemoryMatchStore } from '@/lib/multiplayer/server/InMemoryMatchStore';
import {
  bindCampaignSessionParticipant,
  revokeCampaignSessionParticipant,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import {
  createJournalNative,
  eventTypes,
  postCommand,
  replayed,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';
import { type IHolder, mintHolder, repairsSpend } from './campaignRouteFixture';

const ID = 'campaign-command-absent';
const spend = repairsSpend(ID);
const PAUSED = {
  status: 409,
  json: { kind: 'blocked', reason: 'campaign-paused-gm-absent' },
};
const NOT_SEATED = {
  status: 403,
  json: {
    error: 'cannot command this campaign',
    reason: 'not-campaign-participant',
  },
};
const COMMITTED = { status: 200, json: { kind: 'committed' } };

let gm: IHolder;
let guest: IHolder;
let store: InMemoryMatchStore;
let state: ReturnType<typeof authoritativeStateFromSerializedCampaign>;

/** Gives a participant a seat in one session of the campaign. */
function seat(who: IHolder, role: 'gm' | 'player', sessionId: string): void {
  bindCampaignSessionParticipant({
    campaignId: ID,
    sessionId,
    participantId: who.playerId,
    seat: role,
    boundAt: '2026-12-31T00:00:00.000Z',
  });
}

/** Takes a participant's seat in one session. */
const revoke = (who: IHolder, sessionId: string): boolean =>
  revokeCampaignSessionParticipant({
    campaignId: ID,
    sessionId,
    participantId: who.playerId,
    revokedAt: '2026-12-31T01:00:00.000Z',
  });

/** Stores a session's match, with its host and any players seated. */
async function session(
  matchId: string,
  host: IHolder,
  players: readonly IHolder[] = [],
  arbitrationMode: GmArbitrationMode = 'auto-approve',
): Promise<string> {
  const meta: IMatchMeta = {
    matchId,
    hostPlayerId: host.playerId,
    playerIds: [host.playerId],
    sideAssignments: [{ playerId: host.playerId, side: 'player' }],
    status: 'lobby',
    createdAt: '2026-12-31T00:00:00.000Z',
    updatedAt: '2026-12-31T00:00:00.000Z',
    config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
    layout: '1v1',
    coopCampaign: { campaignId: ID, state, arbitrationMode },
  };
  await store.createMatch(meta);
  seat(host, 'gm', matchId);
  players.forEach((player) => seat(player, 'player', matchId));
  return matchId;
}

/** Ends a session for good, as its host asks. */
const end = (matchId: string) => getCampaignHostRegistry().endSession(matchId);

/** Opens the host of a session as its game master does. */
const host = (matchId: string) =>
  getCampaignHostRegistry().register(matchId, {
    campaignId: ID,
    hostPlayerId: gm.playerId,
    roomCode: 'ABC234',
    state,
    arbitrationMode: 'auto-approve',
  });

const pay = (who: IHolder, commandId: string, amount = 1) =>
  postCommand(ID, { intent: spend(amount, commandId), commandId }, who.wire);

/** Holds up the next read of a match until it is released. */
function holdMatchRead() {
  const real = store.getMatchMeta;
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  let arrive = (): void => undefined;
  const reached = new Promise<void>((resolve) => (arrive = resolve));
  jest.spyOn(store, 'getMatchMeta').mockImplementationOnce(async (matchId) => {
    arrive();
    await released;
    return real.call(store, matchId);
  });
  return { reached, release: () => release() };
}

describe('an HTTP command on a campaign without a live host', () => {
  useTempCampaignDatabase('commands-absent-');

  beforeEach(async () => {
    gm = await mintHolder('absent-gm');
    guest = await mintHolder('absent-guest');
    store = new InMemoryMatchStore({ quiet: true });
    _setDefaultMatchStoreForTests(store);
    const { record } = await createJournalNative(ID);
    state = authoritativeStateFromSerializedCampaign(record);
  });
  afterEach(() => {
    _resetCampaignHostRegistry();
    _resetDefaultMatchStore();
  });

  describe('while the session is open', () => {
    it.each(['auto-approve', 'host-review'] as const)(
      'takes it from the game master and lets a player wait (%s)',
      async (mode) => {
        await session('open', gm, [guest], mode);
        const events = eventTypes(ID);

        expect(await pay(guest, 'guest')).toEqual(PAUSED);
        expect(eventTypes(ID)).toEqual(events);
        expect(await pay(gm, 'gm')).toMatchObject(COMMITTED);
        expect(eventTypes(ID)).toHaveLength(events.length + 1);
        expect(getCampaignHostRegistry().size()).toBe(0);
      },
    );

    it.each([
      [
        'its host was let go',
        (id: string) => getCampaignHostRegistry().releaseUnattended(id),
      ],
      ['the server started again', () => _resetCampaignHostRegistry()],
    ])('is the same after %s', async (_, stop) => {
      const open = await session('open', gm, [guest]);
      await host(open);
      expect(await pay(guest, 'before')).toMatchObject(COMMITTED);
      stop(open);
      const events = eventTypes(ID);

      expect(await pay(guest, 'after')).toEqual(PAUSED);
      expect(eventTypes(ID)).toEqual(events);
      expect(await pay(gm, 'gm')).toMatchObject(COMMITTED);
    });

    it("answers a player's exact retry, and no other use of that id", async () => {
      const open = await session('open', gm, [guest]);
      const other = await mintHolder('absent-other');
      seat(other, 'player', open);
      await host(open);
      expect(await pay(guest, 'cmd')).toMatchObject(COMMITTED);
      _resetCampaignHostRegistry();
      const events = eventTypes(ID);
      const reused = {
        status: 422,
        json: { kind: 'rejected', reason: 'command-id-reused' },
      };

      expect(await pay(guest, 'cmd')).toEqual({
        status: 200,
        json: { kind: 'duplicate', commandId: 'cmd' },
      });
      expect(await pay(guest, 'cmd', 2)).toEqual(reused);
      expect(await pay(other, 'cmd')).toEqual(reused);
      expect(eventTypes(ID)).toEqual(events);
    });

    it('takes the state of a retry from no revoked seat', async () => {
      const open = await session('open', gm, [guest]);
      await host(open);
      await pay(guest, 'cmd');
      _resetCampaignHostRegistry();
      revoke(guest, open);

      expect(await pay(guest, 'cmd')).toEqual(NOT_SEATED);
    });
  });

  it('lets a player wait before the game master has a seat', async () => {
    const open = await session('open', gm);
    getSQLiteService()
      .getDatabase()
      .prepare(`DELETE FROM campaign_session_participant WHERE seat = 'gm'`)
      .run();
    seat(guest, 'player', open);
    expect(await pay(guest, 'cmd')).toEqual(PAUSED);
  });

  describe('once the session has ended', () => {
    it('takes it from its game master alone', async () => {
      const ended = await session('ended', gm, [guest]);
      await host(ended);
      expect(await pay(guest, 'before')).toMatchObject(COMMITTED);
      expect(await end(ended)).toBe('ended');
      const events = eventTypes(ID);

      expect(await pay(guest, 'after')).toEqual(NOT_SEATED);
      expect(await pay(guest, 'before')).toEqual(NOT_SEATED);
      expect(eventTypes(ID)).toEqual(events);
      expect(await pay(gm, 'gm')).toMatchObject(COMMITTED);
    });

    it('refuses its game master while somebody else has the campaign open', async () => {
      await end(await session('ended', gm));
      const next = await mintHolder('absent-next');
      const open = await session('open', next);
      const events = eventTypes(ID);

      expect(await pay(gm, 'gm')).toEqual(NOT_SEATED);
      expect(eventTypes(ID)).toEqual(events);
      expect(await pay(next, 'next')).toMatchObject(COMMITTED);
      await end(open);
      expect(await pay(gm, 'later')).toMatchObject(COMMITTED);
    });
  });

  describe('with seats in several sessions', () => {
    it('gives a player nothing for the ended one', async () => {
      const ended = await session('a-ended', gm, [guest]);
      const open = await session('b-open', gm, [guest]);
      await end(ended);
      const events = eventTypes(ID);

      expect(await pay(guest, 'open')).toEqual(PAUSED);
      revoke(guest, open);
      expect(await pay(guest, 'revoked')).toEqual(NOT_SEATED);
      expect(eventTypes(ID)).toEqual(events);
    });

    it('lets a player wait who led an ended session', async () => {
      await end(await session('a-ended', guest));
      await session('b-open', gm, [guest]);
      expect(await pay(guest, 'cmd')).toEqual(PAUSED);
    });

    it("takes it from the game master of an open session, whatever another's says", async () => {
      await session('a-open', gm, [guest]);
      await session('b-open', guest);
      expect(await pay(guest, 'cmd')).toMatchObject(COMMITTED);
      expect(await pay(gm, 'gm')).toMatchObject(COMMITTED);
    });
  });

  describe('when the match cannot be read', () => {
    it('lets a player wait whose session has a game master and no match', async () => {
      seat(gm, 'gm', 'forgotten');
      seat(guest, 'player', 'forgotten');
      const events = eventTypes(ID);

      expect(await pay(guest, 'guest')).toEqual(PAUSED);
      expect(eventTypes(ID)).toEqual(events);
      expect(await pay(gm, 'gm')).toMatchObject(COMMITTED);
    });

    it('takes it from a seat that no session was ever hosted for', async () => {
      seat(guest, 'player', 'never-hosted');
      expect(await pay(guest, 'cmd')).toMatchObject(COMMITTED);
    });

    it('fails, and writes nothing, for a seat it would have to judge', async () => {
      await end(await session('a-ended', gm));
      await session('b-open', guest);
      const other = await mintHolder('absent-other');
      seat(other, 'player', 'b-open');
      const events = eventTypes(ID);
      jest.spyOn(store, 'getMatchMeta').mockRejectedValue(new Error('down'));

      expect((await pay(gm, 'gm')).status).toBe(500);
      expect((await pay(other, 'other')).status).toBe(500);
      expect(eventTypes(ID)).toEqual(events);
    });

    it('goes on for the only game master the campaign ever had', async () => {
      await session('open', gm, [guest]);
      jest.spyOn(store, 'getMatchMeta').mockRejectedValue(new Error('down'));
      expect(await pay(gm, 'gm')).toMatchObject(COMMITTED);
    });
  });

  describe('while the match is being read', () => {
    it('refuses a seat revoked meanwhile', async () => {
      seat(guest, 'player', 'never-hosted');
      const events = eventTypes(ID);
      const held = holdMatchRead();
      const paying = pay(guest, 'cmd');
      await Promise.race([held.reached, paying]);
      revoke(guest, 'never-hosted');
      held.release();

      expect(await paying).toEqual(NOT_SEATED);
      expect(eventTypes(ID)).toEqual(events);
    });

    it('refuses the former game master of a campaign opened meanwhile', async () => {
      const next = await mintHolder('absent-next');
      await end(await session('a-ended', gm));
      await end(await session('b-ended', next));
      const held = holdMatchRead();
      const paying = pay(gm, 'cmd');
      await Promise.race([held.reached, paying]);
      await session('c-open', next);
      held.release();
      expect(await paying).toEqual(NOT_SEATED);
    });

    it('is in the state of a host that opens meanwhile', async () => {
      await end(await session('a-ended', guest));
      const open = await session('b-open', gm);
      const { balance } = await replayed(ID);
      const held = holdMatchRead();
      const paying = pay(gm, 'cmd', 1_000);
      await Promise.race([held.reached, paying]);
      const opening = host(open);
      await pause(30);
      expect(getCampaignHostRegistry().size()).toBe(0);
      held.release();
      const [entry, answer] = await Promise.all([opening, paying]);

      expect(answer).toMatchObject(COMMITTED);
      expect(entry.host.getState().balance).toBe(balance - 1_000);
    });
  });
});
