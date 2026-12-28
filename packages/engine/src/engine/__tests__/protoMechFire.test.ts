/**
 * Fire on a ProtoMech, from inferno missiles and in a burning hex: a location
 * is gone, without a critical roll (MegaMek 48fcb2f64
 * TWGameManager.java:7690-7726, :17637-17670).
 */
import { GameEventType, type IGameEvent, TerrainType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import { SAMPLE_PROTO_INIT } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { resolveNativeAttackHitEvents } from '@/utils/gameplay/nativeAttackHitEvents';
import { burnUnitsInFire } from '@/utils/gameplay/unitsInFire';

import { makeGrid } from './attackSessionFixtures';
import { TARGET_HEX, twoHexBattle } from './twoHexBattle.test-helpers';

const battle = () =>
  twoHexBattle(
    { unitType: UnitType.PROTOMECH, protoMechInit: SAMPLE_PROTO_INIT },
    [START_FIRES],
  );

/** Dice in order, then 5s, which keep a pilot conscious. */
function dice(values: readonly number[]) {
  const queue = [...values];
  return () => queue.shift() ?? 5;
}

/** What the events destroyed and hurt, by type. */
function losses(events: readonly IGameEvent[]) {
  const of = (type: GameEventType) =>
    events.filter((event) => event.type === type);
  return {
    locations: of(GameEventType.LocationDestroyed).map(
      ({ payload }) => (payload as { location: string }).location,
    ),
    criticals: of(GameEventType.CriticalHitResolved).length,
    wounds: of(GameEventType.PilotHit).length,
    destroyed: of(GameEventType.UnitDestroyed).length,
  };
}

const NOTHING = { locations: [], criticals: 0, wounds: 0, destroyed: 0 };
const HEAD_GONE = { ...NOTHING, locations: ['Head'], wounds: 1 };

describe('a ProtoMech in a burning hex when movement ends', () => {
  const burn = (values: readonly number[]) => {
    const session = battle();
    const terrain = JSON.stringify([{ type: TerrainType.Fire, level: 1 }]);
    const grid = makeGrid(4, [{ coord: TARGET_HEX, terrain }]);
    const after = burnUnitsInFire(session, dice(values), grid);
    return losses(after.events.slice(session.events.length));
  };

  it.each([
    ['is safe on 8', [4, 4], NOTHING],
    ['loses the location it rolls', [4, 3, 6, 6], HEAD_GONE],
    ['is unharmed on a near miss', [4, 3, 1, 2], NOTHING],
  ])('%s', (_name, values, expected) => {
    expect(burn(values)).toEqual(expected);
  });

  it('is destroyed with its torso', () => {
    expect(burn([4, 3, 3, 4])).toMatchObject({
      locations: ['Torso'],
      criticals: 0,
      destroyed: 1,
    });
  });
});

describe('a pilot with one point of Edge in a burning hex', () => {
  it('cannot spend it again on the knockout roll the fire causes', () => {
    const session = twoHexBattle(
      {
        unitType: UnitType.PROTOMECH,
        protoMechInit: SAMPLE_PROTO_INIT,
        abilities: ['edge_when_fire', 'edge_when_ko'],
        edgePointsRemaining: 1,
      },
      [START_FIRES],
    );
    const terrain = JSON.stringify([{ type: TerrainType.Fire, level: 1 }]);
    const grid = makeGrid(4, [{ coord: TARGET_HEX, terrain }]);
    // Fire 7, its reroll 2, the head, and a knockout roll of 2.
    const after = burnUnitsInFire(
      session,
      dice([4, 3, 1, 1, 6, 6, 1, 1]),
      grid,
    );

    expect(after.currentState.units.e1).toMatchObject({
      pilotConscious: false,
      edgePointsRemaining: 0,
    });
  });
});

describe('inferno missiles on a ProtoMech', () => {
  const burn = (
    missiles: number,
    waiting: number,
    values: readonly number[],
  ) => {
    const session = battle();
    const d6Roller = dice(values);
    return resolveNativeAttackHitEvents({
      gameId: session.id,
      phase: session.currentState.phase,
      turn: 1,
      history: session.events,
      attackerId: 'p1',
      attackerPosition: { q: 0, r: 0 },
      targetId: 'e1',
      targetState: {
        ...session.currentState.units.e1,
        pendingExternalHeat: waiting,
      },
      weaponId: 'srm-6',
      weaponData: {
        weaponId: 'srm-6',
        weaponName: 'SRM 6',
        damage: 2 * missiles,
        heat: 4,
        mode: 'Heat',
      },
      attackRollTotal: 8,
      toHitNumber: 4,
      attackDirection: 'front',
      diceRoller: () => roll2d6(d6Roller),
      d6Roller,
    })!;
  };

  it('burn a location for every third one of the turn', () => {
    expect(losses(burn(2, 0, [6, 6]))).toEqual(NOTHING);
    expect(losses(burn(1, 2, [6, 6]))).toEqual(HEAD_GONE);
    expect(burn(1, 2, [6, 6])[0]?.payload).toMatchObject({
      damage: 0,
      targetHeat: 1,
    });
  });

  it('burn two for six, the second after the pilot has rolled', () => {
    expect(losses(burn(6, 0, [6, 6, 5, 5, 1, 3]))).toMatchObject({
      locations: ['Head', 'Right Arm'],
      criticals: 0,
    });
  });
});
