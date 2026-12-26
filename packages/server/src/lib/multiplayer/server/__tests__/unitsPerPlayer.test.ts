/**
 * Sides of different size and teammates who bring different numbers of units:
 * each player commands exactly their own, also after a server restart.
 */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { GamePhase, GameSide } from '@/types/gameplay';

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
