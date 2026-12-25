/**
 * Which guns of a spheroid reach what (MegaMek 48fcb2f64,
 * ComputeToHitIsImpossible.java:866-938). Its place is the origin.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { Facing } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { spheroidGunBlockedReason } from '../spheroidGuns';
import { createAerospaceCombatState } from '../state';

function craft(altitude: number, hexes = 0, spheroid = true): IUnitGameState {
  return {
    id: `craft-${altitude}`,
    unitType: UnitType.SMALL_CRAFT,
    position: { q: 0, r: -hexes },
    facing: Facing.North,
    combatState: {
      kind: 'aero',
      state: {
        ...createAerospaceCombatState({
          maxSI: 8,
          armorByArc: { nose: 20, leftWing: 20, rightWing: 20, aft: 20 },
          heatSinks: 10,
          fuelPoints: 40,
          safeThrust: 4,
          maxThrust: 6,
          altitude,
          airborneState: altitude > 0 ? 'airborne' : 'grounded',
        }),
        ...(spheroid ? { spheroid: true as const } : {}),
      },
    },
  } as unknown as IUnitGameState;
}

const mech = {
  id: 'mech',
  unitType: UnitType.BATTLEMECH,
  position: { q: 0, r: -4 },
} as unknown as IUnitGameState;

const GUNS = ['NOSE', 'LEFT_SIDE', 'RIGHT_SIDE', 'HULL', 'AFT'];

const bearing = (attacker: IUnitGameState, target: IUnitGameState) =>
  GUNS.filter(
    (location) =>
      spheroidGunBlockedReason(attacker, target, { location }) === undefined,
  );

it.each([
  ['a unit on the ground', craft(4), mech, ['AFT']],
  ['a lower aircraft', craft(4), craft(3, 40), ['AFT']],
  [
    'an aircraft at its own height',
    craft(4),
    craft(4, 40),
    ['LEFT_SIDE', 'RIGHT_SIDE', 'HULL'],
  ],
  // Three of range over the ground, one up.
  [
    'a higher aircraft far off',
    craft(4),
    craft(5, 40),
    ['NOSE', 'LEFT_SIDE', 'RIGHT_SIDE', 'HULL'],
  ],
  // One of range over the ground, one up: the dead zone.
  ['a higher aircraft close by', craft(4), craft(5, 16), ['NOSE']],
  [
    'an aircraft in the air, from the ground',
    craft(0),
    craft(3, 5),
    ['NOSE', 'LEFT_SIDE', 'RIGHT_SIDE', 'HULL'],
  ],
  [
    'a unit on the ground, from the ground',
    craft(0),
    mech,
    ['LEFT_SIDE', 'RIGHT_SIDE', 'HULL'],
  ],
])('against %s', (_, attacker, target, guns) => {
  expect(bearing(attacker, target)).toEqual(guns);
});

it('lets a landed spheroid fire its nose launchers indirectly', () => {
  expect(
    spheroidGunBlockedReason(craft(0), mech, {
      location: 'NOSE',
      mode: 'Indirect',
    }),
  ).toBeUndefined();
});

it('leaves an aerodyne to its arcs', () => {
  expect(bearing(craft(4, 0, false), mech)).toEqual(GUNS);
});
