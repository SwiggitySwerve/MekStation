/** When a unit counts as crippled, per family (MegaMek 48fcb2f64 `isCrippled`). */
import { CockpitType } from '@/types/construction/CockpitType';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IUnitGameState,
} from '@/types/gameplay';

import { isUnitCrippled } from '../crippledUnit';

const LOCATIONS = [
  'head',
  'center_torso',
  'left_torso',
  'right_torso',
  'left_arm',
  'right_arm',
  'left_leg',
  'right_leg',
];
const each = (value: number) =>
  Object.fromEntries(LOCATIONS.map((location) => [location, value]));

function unit(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    id: 'u',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: each(10),
    structure: each(10),
    startingInternalStructure: each(10),
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

const hits = (parts: Partial<NonNullable<IUnitGameState['componentDamage']>>) =>
  unit({
    componentDamage: {
      engineHits: 0,
      gyroHits: 0,
      sensorHits: 0,
      lifeSupport: 0,
      cockpitHit: false,
      actuators: {},
      weaponsDestroyed: [],
      heatSinksDestroyed: 0,
      jumpJetsDestroyed: 0,
      ...parts,
    },
  });
const internals = (damaged: string[], armor = each(10)) =>
  unit({
    armor,
    structure: {
      ...each(10),
      ...Object.fromEntries(damaged.map((location) => [location, 9])),
    },
  });
const weaponLocationById = { 'ac-1': 'right_arm', 'ml-1': 'left_torso' };

type CombatState = NonNullable<IUnitGameState['combatState']>;
const withState = (kind: string, state: object, more = {}) =>
  unit({ combatState: { kind, state } as unknown as CombatState, ...more });
const tank = (
  armor: object,
  structure: object,
  destroyedLocations = [] as string[],
) => withState('vehicle', { armor, structure, destroyedLocations });
const squad = (alive: number) =>
  withState('squad', {
    squadSize: 4,
    troopers: [0, 1, 2, 3].map((index) => ({ alive: index < alive })),
  });
const platoon = (survivingTroopers: number) =>
  withState('platoon', { startingTroopers: 28, survivingTroopers });
const fighter = (currentSI: number, more = {}) =>
  withState('aero', { maxSI: 10, currentSI }, more);

describe('isUnitCrippled', () => {
  it.each<[string, boolean, IUnitGameState]>([
    ['an intact ’Mech', false, unit()],
    ['two damaged limbs', false, internals(['left_arm', 'left_leg'])],
    [
      'three damaged limbs',
      true,
      internals(['left_arm', 'left_leg', 'right_leg']),
    ],
    [
      'two torsos damaged under remaining armor',
      false,
      internals(['left_torso', 'center_torso']),
    ],
    [
      'two torsos damaged with their armor gone',
      true,
      internals(['left_torso', 'center_torso'], each(0)),
    ],
    ['a lost arm', false, unit({ destroyedLocations: ['left_arm'] })],
    ['a lost side torso', true, unit({ destroyedLocations: ['left_torso'] })],
    ['one engine hit', false, hits({ engineHits: 1 })],
    ['two engine hits', true, hits({ engineHits: 2 })],
    ['an engine and a gyro hit', true, hits({ engineHits: 1, gyroHits: 1 })],
    ['one sensor hit', false, hits({ sensorHits: 1 })],
    ['two sensor hits', true, hits({ sensorHits: 2 })],
    [
      'two head sensor hits with a torso cockpit',
      false,
      { ...hits({ sensorHits: 2 }), cockpitType: CockpitType.TORSO_MOUNTED },
    ],
    ['three pilot hits', false, unit({ pilotWounds: 3 })],
    ['four pilot hits', true, unit({ pilotWounds: 4 })],
    [
      'one of two weapons lost',
      false,
      unit({ weaponLocationById, destroyedLocations: ['right_arm'] }),
    ],
    [
      'every weapon lost or jammed',
      true,
      unit({
        weaponLocationById,
        destroyedLocations: ['right_arm'],
        jammedWeapons: ['ml-1'],
      }),
    ],
    [
      'the last gun charging its capacitor',
      false,
      unit({
        weaponLocationById,
        destroyedLocations: ['right_arm'],
        ppcCapacitors: { 'ml-1': 'charging' },
      }),
    ],
    [
      'a tank with armor on every side and no turret',
      false,
      tank({ Front: 1, Left: 1, Right: 1, Rear: 1 }, { Front: 5, Left: 5 }),
    ],
    [
      'a tank with one side stripped',
      true,
      tank({ Front: 5, Left: 0 }, { Front: 5, Left: 5 }),
    ],
    [
      'a tank whose turret is gone',
      true,
      tank({ Front: 5, Turret: 0 }, { Front: 5, Turret: 0 }, ['Turret']),
    ],
    ['a fighter at half structure', false, fighter(5)],
    ['a fighter below half structure', true, fighter(4)],
    [
      'a fighter with an engine hit',
      true,
      fighter(10, { componentDamage: hits({ engineHits: 1 }).componentDamage }),
    ],
    ['a squad with half its troopers', false, squad(2)],
    ['a squad below half', true, squad(1)],
    ['a platoon at a quarter', false, platoon(7)],
    ['a platoon below a quarter', true, platoon(6)],
    [
      'a ProtoMech with three pilot hits',
      false,
      withState('proto', {}, { pilotWounds: 3 }),
    ],
    [
      'a ProtoMech with four pilot hits',
      true,
      withState('proto', {}, { pilotWounds: 4 }),
    ],
  ])('%s: %s', (_name, crippled, subject) => {
    expect(isUnitCrippled(subject)).toBe(crippled);
  });
});
