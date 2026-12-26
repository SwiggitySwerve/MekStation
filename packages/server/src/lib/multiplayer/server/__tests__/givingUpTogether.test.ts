/**
 * Teammates who are both here give up only together: one proposes it, the
 * others agree or decline, and the other side reads nothing of it. A hidden
 * battle does not tell the other side that a player has no unit left either.
 */
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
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
      expect(await decline(by)).toEqual([]);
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
