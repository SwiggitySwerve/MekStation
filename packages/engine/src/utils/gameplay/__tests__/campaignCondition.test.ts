/** @spec openspec/specs/game-session-management/spec.md */
import { GameSide, type IGameUnit } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  createGameSession,
  hydrateGameSessionFromEvents,
} from '../gameSessionCore';
import { deriveStateAtSequence } from '../gameState';
import {
  baseGameUnit,
  SAMPLE_AERO_INIT,
  SAMPLE_VEHICLE_INIT,
} from '../gameState/__tests__/initialization.combatState.fixtures';

const condition = {
  pilotWounds: 2,
  heat: 3,
  armor: { head: 5 },
  structure: { head: 2 },
  ammo: { bin: 4 },
};
const unit = {
  id: 'player-1',
  side: GameSide.Player,
  name: 'Pilot',
  unitRef: 'design',
  pilotRef: 'original-pilot',
  gunnery: 4,
  piloting: 5,
  armorByLocation: { head: 9 },
  structureByLocation: { head: 3 },
  ammoConstruction: [
    {
      binId: 'bin',
      weaponType: 'AC/5',
      location: 'right_torso',
      maxRounds: 20,
      damagePerRound: 5,
      isExplosive: true,
    },
  ],
  campaignCondition: condition,
};
const config = {
  mapRadius: 8,
  turnLimit: 20,
  victoryConditions: ['destroy_all'],
  optionalRules: [],
  seed: 5,
};
function open(input: IGameUnit) {
  return createGameSession(
    {
      ...config,
      houseRules: {
        baseId: 'mekstation',
        baseVersion: 1,
        sourceRevision: 3,
        values: { rangedPenaltyPerWound: 0, hullDownCover: 'replace' },
      },
    },
    [input],
  );
}

it('reconstructs pilot wounds, heat, armor, internals and ammunition from the opening without losing construction maxima', () => {
  const session = open(unit);
  const recovered = hydrateGameSessionFromEvents(
    session.id,
    JSON.parse(JSON.stringify(session.events)),
  );
  expect(recovered.currentState.units[unit.id]).toMatchObject({
    pilotWounds: 2,
    heat: 3,
    armor: { head: 5 },
    structure: { head: 2 },
    startingInternalStructure: { head: 3 },
    ammoState: { bin: { remainingRounds: 4, maxRounds: 20 } },
  });
  expect(recovered.units[0].armorByLocation).toEqual({ head: 9 });
  expect(recovered.currentState).toEqual(session.currentState);
});

it('starts with the locations and parts the unit had already lost', () => {
  const hit = (componentType: string, slotIndex: number) => ({
    location: 'head',
    slotIndex,
    componentType,
    componentName: componentType,
    effect: 'hit',
    destroyed: true,
  });
  const damaged: IGameUnit = {
    ...unit,
    armorByLocation: { head: 9, left_arm: 8 },
    structureByLocation: { head: 3, left_arm: 6 },
    campaignCondition: {
      ...condition,
      armor: { head: 5, left_arm: 0 },
      structure: { head: 2, left_arm: 0 },
      destroyedLocations: ['left_arm'],
      criticalHits: [hit('engine', 0), hit('engine', 1), hit('gyro', 3)],
    },
  };
  const session = open(damaged);
  const recovered = hydrateGameSessionFromEvents(
    session.id,
    JSON.parse(JSON.stringify(session.events)),
  );
  expect(recovered.currentState).toEqual(session.currentState);
  expect(recovered.currentState.units[unit.id]).toMatchObject({
    destroyed: false,
    destroyedLocations: ['left_arm'],
    componentDamage: { engineHits: 2, gyroHits: 1 },
  });
});

const vehicle = baseGameUnit({
  unitType: UnitType.VEHICLE,
  vehicleInit: SAMPLE_VEHICLE_INIT,
  armorByLocation: { ...SAMPLE_VEHICLE_INIT.armor },
  structureByLocation: { ...SAMPLE_VEHICLE_INIT.structure },
  campaignCondition: {
    ...condition,
    armor: { ...SAMPLE_VEHICLE_INIT.armor, Front: 0 },
    structure: { ...SAMPLE_VEHICLE_INIT.structure, Front: 3 },
    ammo: {},
  },
});

it('uses the saved vehicle armor and structure in the damage model, including depleted armor', () => {
  const { id, events } = open(vehicle);
  const restored = hydrateGameSessionFromEvents(
    id,
    JSON.parse(JSON.stringify(events)),
  );
  const state = restored.currentState.units[vehicle.id];
  expect(state.combatState).toMatchObject({
    kind: 'vehicle',
    state: { armor: state.armor, structure: state.structure },
  });
  expect(state.armor.Front).toBe(0);
  expect(state.structure.Front).toBe(3);
  expect(restored.units[0].vehicleInit).toEqual(SAMPLE_VEHICLE_INIT);
});

const fighter = baseGameUnit({
  unitType: UnitType.AEROSPACE,
  aerospaceInit: SAMPLE_AERO_INIT,
  armorByLocation: SAMPLE_AERO_INIT.armorByArc,
  structureByLocation: { si: SAMPLE_AERO_INIT.maxSI },
  campaignCondition: {
    ...condition,
    armor: { ...SAMPLE_AERO_INIT.armorByArc, nose: 0, aft: 8 },
    structure: { si: 4 },
    ammo: {},
  },
});

it('restores aerospace arc damage, SI and heat while retaining both construction ceilings', () => {
  const { id, events } = open(fighter);
  const state = deriveStateAtSequence(id, JSON.parse(JSON.stringify(events)), 0)
    .units[fighter.id];
  expect(state.combatState).toMatchObject({
    kind: 'aero',
    state: {
      armorByArc: { ...SAMPLE_AERO_INIT.armorByArc, nose: 0, aft: 8 },
      armorByArcMax: SAMPLE_AERO_INIT.armorByArc,
      currentSI: 4,
      maxSI: SAMPLE_AERO_INIT.maxSI,
      heat: condition.heat,
    },
  });
});

it.each([
  [
    'vehicle armor',
    { ...vehicle, armorByLocation: { ...vehicle.armorByLocation, Front: 21 } },
  ],
  ['fighter SI', { ...fighter, structureByLocation: { si: 9 } }],
  [
    'mixed damage models',
    {
      ...vehicle,
      unitType: UnitType.AEROSPACE,
      aerospaceInit: SAMPLE_AERO_INIT,
    },
  ],
] as const)('rejects conflicting construction limits for %s', (_, input) => {
  expect(() => open(input)).toThrow(/construction/i);
});

it('detaches and seals starting units on creation and when reading a serialized opening', () => {
  const input = JSON.parse(JSON.stringify(unit));
  const session = open(input);
  input.campaignCondition.armor.head = 0;
  input.ammoConstruction[0].maxRounds = 1;
  expect(session.units[0]).toEqual(unit);
  const external = JSON.parse(JSON.stringify(session.events));
  const restored = hydrateGameSessionFromEvents(session.id, external);
  external[0].payload.units[0].campaignCondition.ammo.bin = 0;
  expect(restored.units[0]).toEqual(unit);
  expect(Object.isFrozen(restored.units[0].ammoConstruction?.[0])).toBe(true);
  expect(Object.isFrozen(restored.units[0].campaignCondition?.armor)).toBe(
    true,
  );
  expect(restored.events[0].payload).toMatchObject({ units: [unit] });
});

it('rejects an unsupported producer, omitted locations, extra bins and conditions beyond construction limits', () => {
  expect(createGameSession(config, [unit]).events[0].payload).toMatchObject({
    replayFidelityVersion: 3,
    units: [unit],
  });
  const { id, events } = open(unit);
  const unversioned = { ...events[0], payload: { config, units: [unit] } };
  expect(() => deriveStateAtSequence(id, [unversioned], 0)).toThrow(
    /recorded battle opening/,
  );
  expect(() =>
    open({
      ...unit,
      ammoConstruction: [...unit.ammoConstruction, ...unit.ammoConstruction],
    }),
  ).toThrow(/bin/i);
  const invalid: Partial<NonNullable<IGameUnit['campaignCondition']>>[] = [
    { armor: {} },
    { armor: { head: 10 } },
    { structure: { head: -1 } },
    { ammo: { bin: 5, other: 2 } },
    { ammo: { bin: 21 } },
    { heat: 0.5 },
    { pilotWounds: 6 },
    { pilotWounds: -1 },
    { destroyedLocations: ['tail'] },
  ];
  for (const patch of invalid) {
    const modified = { ...unit, campaignCondition: { ...condition, ...patch } };
    expect(() => open(modified)).toThrow();
  }
});
