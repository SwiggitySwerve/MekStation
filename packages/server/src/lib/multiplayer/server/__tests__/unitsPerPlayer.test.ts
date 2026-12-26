/**
 * Sides of different size and teammates who bring different numbers of units:
 * each player commands exactly their own, also after a server restart.
 */
import type { IIntent } from '@/types/multiplayer/Protocol';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import {
  GamePhase,
  GameSide,
  type IUnitControlChangedPayload,
} from '@/types/gameplay';

import { describeMatchRecord } from '../matchRecord';
import { readRecordHeader } from '../matchRecordAdoption';
import {
  CREW_MATCH,
  type CrewBattle,
  refusals,
} from './coopUnitControl.test-helpers';
import { openSeated } from './seatedMatch.test-helpers';

let battle: CrewBattle;

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

/** Whoever wins the initiative chooses who moves first. */
const toMovement = (enemy: string) =>
  battle
    .untilPhase(GamePhase.Movement)
    .catch(() => battle.untilPhase(GamePhase.Movement, enemy));

/** Ends the Movement phase; every order of another player is refused. */
async function moveAll(owners: Readonly<Record<string, string>>) {
  const players = new Set(Object.values(owners));
  const moved: string[] = [];
  while (battle.activeUnitId) {
    const unitId = battle.activeUnitId;
    for (const other of players)
      if (other !== owners[unitId])
        expect(refusals(await battle.pass(other, unitId))).toHaveLength(1);
    expect(refusals(await battle.pass(owners[unitId]!, unitId))).toEqual([]);
    moved.push(unitId);
  }
  expect(moved.sort()).toEqual(Object.keys(owners));
}

it('plays one against two', async () => {
  battle = await openSeated('1v2', ['host', 'guest', 'ally']);
  await toMovement('guest');
  await moveAll({ 'unit-1': 'host', 'unit-2': 'guest', 'unit-3': 'ally' });
});

describe('teammates with two units and one', () => {
  const OWNERS = {
    'unit-1': 'host',
    'unit-2': 'host',
    'unit-3': 'guest',
    'unit-4': 'rival',
  };
  beforeEach(async () => {
    battle = await openSeated('3v1', ['host', 'host', 'guest', 'rival'], {
      unitsPerPlayer: 2,
    });
  });

  it('gives each of them their own, also after a restart', async () => {
    await toMovement('rival');
    await battle.restart();
    for (const player of ['host', 'guest', 'rival']) await battle.join(player);
    await moveAll(OWNERS);
  });

  it('names them in a record header an older build reads', async () => {
    const meta = await battle.store.getMatchMeta(CREW_MATCH);
    const header = describeMatchRecord(meta, meta.createdAt);
    expect(readRecordHeader(header)).toEqual(header);
    expect(
      header.players.map(({ playerId, side, unitIds }) => [
        playerId,
        side,
        unitIds,
      ]),
    ).toEqual([
      ['host', GameSide.Player, ['unit-1', 'unit-2']],
      ['guest', GameSide.Player, ['unit-3']],
      ['rival', GameSide.Opponent, ['unit-4']],
    ]);
  });
});

it('counts a player with two seats once when somebody is away', async () => {
  battle = await openSeated('2v2', ['host', 'host', 'guest', 'guest'], {
    unitsPerPlayer: 2,
    fogOfWar: true,
  });
  const lobby = (playerId: string) =>
    battle.sockets
      .get(playerId)!
      .frames.flatMap((frame) => (frame.kind === 'LobbyUpdated' ? [frame] : []))
      .at(-1);
  const told = () =>
    battle.sockets
      .get('host')!
      .frames.filter(
        (frame) =>
          frame.kind === 'Event' &&
          JSON.stringify(frame).includes('unit_control_changed'),
      );
  const order = async (by: string, intent: IIntent['intent']) =>
    refusals(await battle.order(by, intent));

  await toMovement('guest');
  while (!['unit-3', 'unit-4'].includes(battle.activeUnitId!))
    await battle.pass('host', battle.activeUnitId!);
  // Asked about either seat, one player is asked, and marked once.
  const [, , first, second] = (await battle.store.getMatchMeta(CREW_MATCH))
    .seats!;
  expect(
    await order('host', { kind: 'MarkAway', slotId: second.slotId }),
  ).toEqual([]);
  expect(lobby('host')?.away?.asked).toEqual(['guest']);
  jest.advanceTimersByTime(30_000);
  await battle.idle();
  expect(lobby('host')?.away).toEqual({ marked: ['guest'], votes: [] });

  // One answer hands over both units, with one notice for the other side.
  expect(
    await order('host', { kind: 'MarkSeatAi', slotId: first.slotId }),
  ).toEqual([]);
  expect(battle.host.isPausedForReconnect()).toBe(false);
  const changes = async () =>
    (await battle.controlChanges()).map((change) => {
      const { unitId, controllerPlayerId } =
        change as IUnitControlChangedPayload;
      return [unitId, controllerPlayerId];
    });
  expect(await changes()).toEqual([
    ['unit-3', 'computer'],
    ['unit-4', 'computer'],
  ]);
  expect(told()).toHaveLength(1);

  // Back again, both units return together, with one notice again.
  expect(await order('guest', { kind: 'EndAway' })).toEqual([]);
  while (battle.activeUnitId) await battle.pass('host', battle.activeUnitId);
  await battle.nextPhase('host');
  expect((await changes()).slice(2)).toEqual([
    ['unit-3', 'guest'],
    ['unit-4', 'guest'],
  ]);
  expect(told()).toHaveLength(2);
});

it('takes the one vote of a player with two seats for both', async () => {
  battle = await openSeated('3v1', ['host', 'host', 'ally', 'guest'], {
    unitsPerPlayer: 2,
  });
  const { seats } = await battle.store.getMatchMeta(CREW_MATCH);
  const slotId = seats![3].slotId;
  await battle.away('guest');
  const answer = (by: string) =>
    battle.order(by, { kind: 'MarkSeatAi', slotId });
  await answer('host');
  await answer('host');
  expect((await battle.store.getMatchMeta(CREW_MATCH)).away?.votes).toEqual([
    { slotId, by: 'host', standIn: 'computer' },
  ]);
  expect(await battle.controlChanges()).toEqual([]);
  await answer('ally');
  expect(await battle.controlChanges()).toHaveLength(1);
});
