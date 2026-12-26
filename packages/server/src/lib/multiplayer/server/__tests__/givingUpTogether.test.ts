/**
 * Teammates who are both here give up only together: one proposes it, the
 * others agree or decline, and the other side reads nothing of it. A hidden
 * battle does not tell the other side that a player has no unit left either.
 */
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { EventHistoryBranchError } from '@/lib/events/journal/EventHistoryBranchContract';
import { REBUILD_RETRY_ACTION } from '@/lib/events/journal/EventHistoryCommandAdmission';
import { createUnitDestroyedEvent } from '@/utils/gameplay/gameEvents';
import { logger } from '@/utils/logger';

import { matchMetaFor } from '../fogMatchMeta';
import {
  CREW_MATCH,
  refusals,
  type CrewBattle,
} from './coopUnitControl.test-helpers';
import { openSeated } from './seatedMatch.test-helpers';

let battle: CrewBattle;

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

const PLAYERS = ['host', 'ally', 'guest', 'rival'];
const open = async (config: Parameters<typeof openSeated>[2] = {}) => {
  battle = await openSeated('2v2', PLAYERS, config);
};
const order = async (by: string, intent: IIntent['intent']) =>
  refusals(await battle.order(by, intent));
const concede = (by: string, side = 'opponent') =>
  order(by, { kind: 'Concede', side } as IIntent['intent']);
const decline = (by: string, side = 'opponent') =>
  order(by, { kind: 'DeclineConcede', side } as IIntent['intent']);
const frames = (playerId: string) => battle.sockets.get(playerId)!.frames;
const votes = (playerId: string) =>
  frames(playerId)
    .flatMap((frame) => (frame.kind === 'LobbyUpdated' ? [frame] : []))
    .at(-1)?.away?.votes;
const PROPOSED = [{ slotId: 'bravo-1', by: 'guest', standIn: 'gives-up' }];

describe('lost acknowledgements in a journaled battle', () => {
  const agree = { kind: 'Concede', side: 'opponent' } as const;
  const propose = { ...agree, proposalOnly: true } as const;
  const cancel = { kind: 'DeclineConcede', side: 'opponent' } as const;

  it('requires a fresh agreement after the third player leaves', async () => {
    battle = await openSeated(
      '3v3',
      ['host', 'ally', 'friend', 'guest', 'rival', 'third'],
      {},
      true,
    );
    expect(await concede('guest')).toEqual([]);
    const head = () => {
      const replay = frames('rival');
      const streamGeneration = replay.find(
        (frame) => frame.kind === 'ReplayStart',
      )?.streamGeneration;
      if (!streamGeneration) throw new Error('Expected a journaled replay');
      return {
        streamGeneration,
        deliveryCursor:
          replay.find((frame) => frame.kind === 'ReplayEnd')
            ?.toDeliverySequence ?? -1,
      };
    };
    const expectedHead = head();
    const again = () =>
      battle.host.handleIntent(
        {
          kind: 'Intent',
          matchId: CREW_MATCH,
          playerId: 'rival',
          ts: '2026-12-26T00:00:00.000Z',
          intent: agree,
          intentId: 'second',
          expectedHead,
        },
        'rival-connection',
        'rival',
        'socket',
      );
    expect(refusals(await again())).toEqual([]);
    expect(votes('guest')).toHaveLength(2);
    await battle.away('third');
    await battle.drop('rival');
    await battle.join('rival');
    expect(head()).toEqual(expectedHead);
    expect(refusals(await again())).toEqual([]);
    expect(await battle.ended()).toBe(false);
    expect(await concede('rival')).toEqual([]);
    expect(await battle.ended()).toBe(true);
  });

  it('does not reopen a declined proposal or cancel a new one after restart', async () => {
    battle = await openSeated('2v2', PLAYERS, {}, true);
    const ask = () =>
      battle.order('guest', propose, { intentId: 'private-ask' });
    const no = () => battle.order('rival', cancel, { intentId: 'private-no' });
    expect(refusals(await ask())).toEqual([]);
    expect(votes('rival')).toEqual(PROPOSED);
    expect(refusals(await no())).toEqual([]);
    await battle.restart();
    for (const id of PLAYERS) await battle.join(id);
    const before = await battle.store.getMatchMeta(CREW_MATCH);
    expect(refusals(await ask())).toEqual([]);
    expect(await battle.store.getMatchMeta(CREW_MATCH)).toEqual(before);
    expect(votes('rival')).toBeUndefined();
    expect(await concede('guest')).toEqual([]);
    expect(refusals(await no())).toEqual([]);
    expect(votes('guest')).toEqual([{ ...PROPOSED[0], proposalNumber: 2 }]);
    const meta = await battle.store.getMatchMeta(CREW_MATCH);
    for (const id of PLAYERS)
      expect(JSON.stringify(matchMetaFor(meta, id))).not.toContain('private-');
    expect(JSON.stringify(frames('host'))).not.toContain('private-');
  });

  it('binds each id to its voter and decision, including an earlier no-op decline', async () => {
    battle = await openSeated('2v2', PLAYERS, {}, true);
    const id = { intentId: 'shared-id' };
    expect(refusals(await battle.order('rival', cancel, id))).toEqual([]);
    expect(refusals(await battle.order('guest', propose, id))).toEqual([]);
    expect(votes('rival')).toEqual(PROPOSED);
    expect(refusals(await battle.order('rival', cancel, id))).toEqual([]);
    expect(votes('guest')).toEqual(PROPOSED);
    expect(refusals(await battle.order('rival', agree, id))).toHaveLength(1);
    expect(await battle.ended()).toBe(false);
    expect(await decline('rival')).toEqual([]);
    expect(votes('guest')).toBeUndefined();
  });

  it.each([false, true])(
    'keeps rebuild and branch refusals private with fog %s',
    async (fogOfWar) => {
      battle = await openSeated('2v2', PLAYERS, { fogOfWar }, true);
      const warn = jest.spyOn(logger, 'warn');
      jest.spyOn(battle.store, 'readMatchStreamRebuild').mockReturnValueOnce({
        kind: 'rebuilding',
        code: 'PROJECTION_REBUILDING',
        action: REBUILD_RETRY_ACTION,
        retryable: true,
        leaseId: 'lease',
        owner: 'owner',
        fencingEpoch: 1,
        activeHead: { branchId: 'main', revision: 1, effectiveGeneration: 1 },
      });
      expect(await battle.order('guest', propose)).toMatchObject([
        { code: 'PROJECTION_REBUILDING' },
      ]);
      jest
        .spyOn(battle.store, 'readEffectiveHead')
        .mockImplementationOnce(() => {
          throw new EventHistoryBranchError('branch-integrity', 'broken');
        });
      expect(await battle.order('guest', agree)).toMatchObject([
        { code: 'MATCH_QUARANTINED' },
      ]);
      expect(warn).not.toHaveBeenCalled();
    },
  );
});

describe.each([false, true])(
  'replacement concession, journal %s',
  (authority) => {
    const side = 'opponent';
    const propose = { kind: 'Concede', side, proposalOnly: true } as const;
    it.each(['Concede', 'DeclineConcede'] as const)(
      'refuses delayed %s even after restarting with the replacement',
      async (kind) => {
        battle = await openSeated('2v2', PLAYERS, {}, authority);
        const saved = await battle.store.getEvents(CREW_MATCH);
        const visible = async () =>
          matchMetaFor(await battle.store.getMatchMeta(CREW_MATCH), 'host');
        const before = await visible();
        expect(await order('guest', propose)).toEqual([]);
        expect(await decline('guest')).toEqual([]);
        expect(await order('guest', propose)).toEqual([]);
        expect(await visible()).toEqual(before);
        await battle.restart();
        for (const id of PLAYERS) await battle.join(id);
        const pending = votes('rival');
        for (const proposalNumber of [undefined, 1, 3]) {
          expect(
            await order('rival', { kind, side, proposalNumber }),
          ).toHaveLength(1);
          expect(await battle.ended()).toBe(false);
          expect(votes('guest')).toEqual(pending);
          expect(await battle.store.getEvents(CREW_MATCH)).toEqual(saved);
        }
        expect(pending?.[0].proposalNumber).toBe(2);
        expect(await order('rival', { kind, side, proposalNumber: 2 })).toEqual(
          [],
        );
        expect(await battle.ended()).toBe(kind === 'Concede');
        if (kind === 'DeclineConcede') expect(votes('guest')).toBeUndefined();
      },
    );
    it('keeps a numbered answer from reopening a withdrawn vote on an older save', async () => {
      battle = await openSeated('2v2', PLAYERS, {}, authority);
      await battle.store.updateMatchMeta(CREW_MATCH, {
        away: { marked: [], votes: PROPOSED },
      });
      const cancel = {
        kind: 'DeclineConcede',
        side,
        proposalNumber: 1,
      } as const;
      const receipt = { intentId: 'withdraw-old' };
      expect(refusals(await battle.order('guest', cancel, receipt))).toEqual(
        [],
      );
      expect(
        await order('rival', { kind: 'Concede', side, proposalNumber: 1 }),
      ).toHaveLength(1);
      expect(await order('guest', propose)).toEqual([]);
      expect(refusals(await battle.order('guest', cancel, receipt))).toEqual(
        [],
      );
      expect(
        refusals(
          await battle.order(
            'guest',
            { ...cancel, proposalNumber: 2 },
            receipt,
          ),
        ),
      ).toHaveLength(1);
      expect(votes('guest')?.[0].proposalNumber).toBe(2);
      expect(await battle.ended()).toBe(false);
    });
  },
);

describe('giving up together', () => {
  it('ends the battle once the teammate agrees', async () => {
    await open();
    expect(await concede('guest')).toEqual([]);
    expect(await battle.ended()).toBe(false);
    expect(votes('rival')).toEqual(PROPOSED);
    expect(await concede('rival')).toEqual([]);
    expect(battle.state.result).toMatchObject({ winner: 'player' });
  });

  it('never turns a delayed proposal into a solo concession', async () => {
    await open();
    const proposal = {
      kind: 'Concede',
      side: 'opponent',
      proposalOnly: true,
    } as const;
    expect(await order('guest', proposal)).toEqual([]);
    await battle.away('rival');
    expect(await order('guest', proposal)).toHaveLength(1);
    expect(await battle.ended()).toBe(false);
    expect(await concede('guest')).toEqual([]);
    expect(await battle.ended()).toBe(true);
  });

  it('refuses a proposal after the battle ends without changing any votes', async () => {
    await open();
    await concede('guest');
    await concede('rival');
    expect(await battle.ended()).toBe(true);
    const before = await battle.store.getMatchMeta(CREW_MATCH);
    expect(await concede('host', 'player')).toHaveLength(1);
    expect(await battle.store.getMatchMeta(CREW_MATCH)).toEqual(before);
  });

  it('keeps refusals of private votes out of the host log', async () => {
    await open();
    const warn = jest.spyOn(logger, 'warn');
    expect(await decline('host')).toHaveLength(1);
    expect(await concede('host')).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('is not agreed by proposing it twice', async () => {
    await open();
    await concede('guest');
    expect(await concede('guest')).toEqual([]);
    expect(votes('guest')).toEqual(PROPOSED);
    expect(await battle.ended()).toBe(false);
  });

  it('is no reason to ask whether the teammate is there', async () => {
    await open();
    await concede('guest');
    expect(
      await order('guest', { kind: 'MarkAway', slotId: 'bravo-2' }),
    ).toHaveLength(1);
  });

  it('stays open while both give orders and through a restart', async () => {
    await open();
    await concede('guest');
    await order('guest', { kind: 'EndAway' });
    await order('rival', { kind: 'Pass', unitId: 'unit-4' });
    await battle.restart();
    for (const player of PLAYERS) await battle.join(player);
    expect(votes('rival')).toEqual(PROPOSED);
    await concede('rival');
    expect(await battle.ended()).toBe(true);
  });

  it('is off when a teammate declines, or the proposer takes it back', async () => {
    await open();
    for (const by of ['rival', 'guest']) {
      await concede('guest');
      expect(
        await order(by, {
          kind: 'DeclineConcede',
          side: 'opponent',
          proposalNumber: votes(by)?.[0].proposalNumber ?? 1,
        }),
      ).toEqual([]);
      expect(votes('guest')).toBeUndefined();
      expect(votes('rival')).toBeUndefined();
    }
    await concede('rival');
    expect(await battle.ended()).toBe(false);
  });

  it('is told to that side alone, also over REST and to who joins', async () => {
    await open();
    const seen = () => ['host', 'ally'].map((id) => frames(id).length);
    const before = seen();
    await concede('guest');
    // Not even that something happened.
    expect(seen()).toEqual(before);
    expect(await decline('host')).toHaveLength(1);
    expect(await concede('host', 'opponent')).toHaveLength(1);
    const meta = await battle.store.getMatchMeta(CREW_MATCH);
    expect(matchMetaFor(meta, 'host')).not.toHaveProperty('away');
    expect(matchMetaFor(meta, 'rival').away?.votes).toEqual(PROPOSED);
    // A change everybody is told about does not carry it either.
    await battle.drop('ally');
    await battle.join('ally');
    for (const player of ['host', 'ally'])
      expect(JSON.stringify(frames(player))).not.toContain('gives-up');
    expect(votes('rival')).toEqual(PROPOSED);
    expect(await decline('rival')).toEqual([]);
    expect(JSON.stringify(frames('host'))).not.toContain('gives-up');
  });

  it('is never finished by a teammate who is gone', async () => {
    await open();
    await concede('guest');
    await battle.drop('rival');
    expect(await concede('guest')).toEqual([]);
    expect(await battle.ended()).toBe(false);
    await battle.awayTimeCounts();
    // Only a new order of the one who is left ends it.
    expect(await battle.ended()).toBe(false);
    expect(await concede('guest')).toEqual([]);
    expect(battle.state.result).toMatchObject({ winner: 'player' });
  });
});

describe('in a hidden battle, a player without a unit who drops out', () => {
  /** What the other side is told from the drop until the player commands again. */
  const told = async (outOfAction: boolean) => {
    await open({ fogOfWar: true, mapRadius: 20 });
    if (outOfAction) {
      await battle.record((game, sequence) =>
        createUnitDestroyedEvent(
          game.id,
          sequence,
          game.currentState.turn,
          game.currentState.phase,
          'unit-3',
          'damage',
        ),
      );
      // This match keeps no journal, so the stored battle is given the event too.
      const { events } = battle.host.getSessionForTests();
      await battle.store.appendEvent(CREW_MATCH, events.at(-1)!);
    }
    const from = frames('host').length;
    await battle.drop('guest');
    await battle.awayTimeCounts();
    const paused = battle.host.isPausedForReconnect();
    expect(
      await order('rival', { kind: 'MarkSeatAi', slotId: 'bravo-1' }),
    ).toEqual([]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    await battle.join('guest');
    const plain = (message: IServerMessage) => {
      const said = message.kind === 'Event' ? message.event : message;
      return JSON.stringify(said, (key, value: unknown) =>
        ['id', 'ts', 'timestamp'].includes(key) ? undefined : value,
      );
    };
    return { paused, frames: frames('host').slice(from).map(plain) };
  };

  it.each([false, true])(
    'pauses even for a whole hidden side, ejected: %s',
    async (ejected) => {
      battle = await openSeated('ffa-3', ['host', 'guest', 'rival'], {
        fogOfWar: true,
        mapRadius: 20,
      });
      if (ejected) {
        expect(
          await order('guest', { kind: 'Eject', unitId: 'unit-2' }),
        ).toEqual([]);
        expect(await battle.ended()).toBe(false);
      }
      await battle.drop('guest');
      expect(battle.host.isPausedForReconnect()).toBe(true);
      expect(
        frames('host')
          .filter((frame) => frame.kind === 'MatchPaused')
          .at(-1),
      ).toMatchObject({ pendingSlots: ['bravo-1'] });
    },
  );

  it('looks to the other side like one who still has some', async () => {
    const alive = await told(false);
    await battle.dispose();
    const out = await told(true);
    expect(alive.paused).toBe(true);
    expect(alive.frames.join()).toContain('given-to-computer');
    expect(out).toEqual(alive);
  });
});
