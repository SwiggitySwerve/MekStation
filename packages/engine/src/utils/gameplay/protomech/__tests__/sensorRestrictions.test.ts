import type { IAttackerState, IUnitGameState } from '@/types/gameplay';

import { MovementType, RangeBracket } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import {
  effectiveSensorHits,
  isProtoMechSensorUnit,
  protoSensorRangeBlocked,
} from '../sensorRestrictions';

function attacker(overrides: Partial<IAttackerState> = {}): IAttackerState {
  return {
    gunnery: 4,
    movementType: MovementType.Stationary,
    heat: 0,
    damageModifiers: [],
    ...overrides,
  };
}

type UnitLike = Pick<
  IUnitGameState,
  'unitType' | 'combatState' | 'componentDamage' | 'destroyedLocations'
>;

function unit(overrides: Partial<UnitLike> = {}): UnitLike {
  return {
    unitType: UnitType.PROTOMECH,
    destroyedLocations: [],
    componentDamage: {
      sensorHits: 0,
    } as IUnitGameState['componentDamage'],
    ...overrides,
  };
}

describe('isProtoMechSensorUnit', () => {
  it.each([
    [{ unitType: UnitType.PROTOMECH }, true],
    [{ unitType: 'protomek' }, true],
    [{ combatStateKind: 'proto' as const }, true],
    [{ combatState: { kind: 'proto' } }, true],
    [{ unitType: UnitType.BATTLEMECH }, false],
    [{ combatStateKind: 'vehicle' as const }, false],
    [{}, false],
  ])('%j -> %s', (input, expected) => {
    expect(
      isProtoMechSensorUnit(
        input as Parameters<typeof isProtoMechSensorUnit>[0],
      ),
    ).toBe(expected);
  });
});

describe('effectiveSensorHits', () => {
  it.each([ProtoLocation.HEAD, 'head'])(
    'counts a destroyed %s as 2 ProtoMech head hits',
    (location) => {
      expect(
        effectiveSensorHits(unit({ destroyedLocations: [location] })),
      ).toBe(2);
    },
  );

  it('does not cap or reclassify non-ProtoMech sensor hits', () => {
    expect(
      effectiveSensorHits(
        attacker({ unitType: UnitType.BATTLEMECH, sensorHits: 3 }),
      ),
    ).toBe(3);
    expect(
      effectiveSensorHits(
        unit({ unitType: UnitType.BATTLEMECH, destroyedLocations: ['head'] }),
      ),
    ).toBe(0);
  });

  it('returns 0 when no sensor data is present', () => {
    expect(effectiveSensorHits(attacker())).toBe(0);
  });
});

describe('protoSensorRangeBlocked', () => {
  const crippled = attacker({ unitType: UnitType.PROTOMECH, sensorHits: 2 });

  it.each([
    [RangeBracket.Short, false],
    [RangeBracket.Medium, false],
    [RangeBracket.Long, true],
    [RangeBracket.Extreme, true],
    [RangeBracket.OutOfRange, false],
  ])('2 head hits, direct %s, no C3 -> blocked %s', (bracket, expected) => {
    expect(protoSensorRangeBlocked(crippled, bracket)).toBe(expected);
  });

  it('destroyed head blocks Long via IUnitGameState', () => {
    expect(
      protoSensorRangeBlocked(
        unit({ destroyedLocations: [ProtoLocation.HEAD] }),
        RangeBracket.Long,
      ),
    ).toBe(true);
  });

  it('BattleMech with 2 sensor hits is not handled by the ProtoMech gate', () => {
    expect(
      protoSensorRangeBlocked(
        attacker({ unitType: UnitType.BATTLEMECH, sensorHits: 2 }),
        RangeBracket.Long,
      ),
    ).toBe(false);
  });
});
