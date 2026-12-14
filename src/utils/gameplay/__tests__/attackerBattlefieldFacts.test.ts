import type { IGameUnit, IUnitGameState } from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import { RangeBracket } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  baseGameUnit,
  SAMPLE_AERO_INIT,
  SAMPLE_VEHICLE_INIT,
} from '../gameState/__tests__/initialization.combatState.fixtures';
import { createInitialUnitState } from '../gameState/initialization';
import {
  isAirborneAerospaceGameUnit,
  isAirborneIndirectAttacker,
  isAirborneIndirectTarget,
} from '../indirectFireSpotters';
import { calculateToHit } from '../toHit/calculate';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '../toHit/stateHydration';

function state(fields: Partial<IGameUnit> = {}) {
  return createInitialUnitState(baseGameUnit(fields), { q: 0, r: 0 });
}

function aero(altitude: number, stale: boolean) {
  return state({
    unitType: UnitType.AEROSPACE,
    isAirborne: stale,
    aerospaceInit: {
      ...SAMPLE_AERO_INIT,
      altitude,
      airborneState: altitude > 0 ? 'airborne' : 'grounded',
    },
  });
}

const airborneTarget = { ...aero(1, false), abilities: ['shaky_stick'] };

function modifiers(
  unit: IUnitGameState,
  terrainFeatures: readonly ITerrainFeature[] = [],
) {
  return calculateToHit({
    attacker: buildWeaponAttackAttackerToHitState(
      unit,
      4,
      undefined,
      undefined,
      undefined,
      { terrainFeatures },
    ),
    target: buildWeaponAttackTargetToHitState(airborneTarget, false),
    rangeBracket: RangeBracket.Short,
    range: 2,
  }).modifiers.map(({ name, value }) => [name, value]);
}

// MegaMek 48fcb2f64 ComputeAbilityMods.java:249-255,
// Entity.java:14126-14146,15944-15948. Both types of flight suppress Shaky Stick.
// Only aerospace flight affects the air-to-ground and indirect-fire rules.
it('resolves aircraft from their represented state despite either stale flag', () => {
  const landed = aero(0, true);
  const flying = aero(2, false);
  expect(modifiers(landed)).toContainEqual(['Shaky Stick', 1]);
  expect(modifiers(flying)).not.toContainEqual(['Shaky Stick', 1]);
  expect(isAirborneAerospaceGameUnit(landed)).toBe(false);
  expect(isAirborneIndirectAttacker(landed)).toBe(false);
  expect(isAirborneIndirectTarget(state(), landed)).toBe(false);
  expect(isAirborneIndirectAttacker(flying)).toBe(true);
  expect(isAirborneIndirectTarget(state(), flying)).toBe(true);
});

it('does not let a stale flag ground or launch an indirect spotter', () => {
  expect(isAirborneAerospaceGameUnit(aero(0, true))).toBe(false);
  expect(isAirborneAerospaceGameUnit(aero(2, false))).toBe(true);
});

it.each([GroundMotionType.VTOL, GroundMotionType.WIGE])(
  'checks the %s attacker against its own roof or bridge',
  (motionType) => {
    const unit = state({
      unitType: UnitType.VEHICLE,
      vehicleInit: { ...SAMPLE_VEHICLE_INIT, altitude: 2, motionType },
    });
    expect(isAirborneAerospaceGameUnit(unit)).toBe(false);
    expect(modifiers(unit)).not.toContainEqual(['Shaky Stick', 1]);
    for (const type of [TerrainType.Building, TerrainType.Bridge]) {
      expect(modifiers(unit, [{ type, level: 2 }])).toContainEqual([
        'Shaky Stick',
        1,
      ]);
      expect(modifiers(unit, [{ type, level: 1 }])).not.toContainEqual([
        'Shaky Stick',
        1,
      ]);
    }
  },
);

it('keeps the legacy airborne attacker fallback for units without a combat envelope', () => {
  expect(modifiers({ ...state(), isAirborne: true })).not.toContainEqual([
    'Shaky Stick',
    1,
  ]);
  expect(modifiers({ ...state(), isAirborne: false })).toContainEqual([
    'Shaky Stick',
    1,
  ]);
  expect(
    isAirborneAerospaceGameUnit({
      ...state(),
      unitType: UnitType.AEROSPACE,
      isAirborne: true,
    }),
  ).toBe(true);
});

// CAMPAIGN-HOUSE-RULES.md:21 defines this ranged-only BattleMech default.
// MegaMek 48fcb2f64 ComputeAttackerToHitMods.java:423-451 handles crew roles separately.
it('keeps the ranged wound default scoped to BattleMech pilots without changing wound state', () => {
  for (const mech of [
    state(),
    state({ unitType: UnitType.BATTLEMECH }),
    state({ unitType: UnitType.OMNIMECH }),
  ]) {
    expect(modifiers({ ...mech, pilotWounds: 2 })).toContainEqual([
      'Pilot Wounds',
      2,
    ]);
    expect(
      modifiers({ ...mech, pilotWounds: 2, abilities: ['pain_resistance'] }),
    ).toContainEqual(['Pilot Wounds', 2]);
  }
  const vehicle = state({
    unitType: UnitType.VEHICLE,
    vehicleInit: SAMPLE_VEHICLE_INIT,
  });
  for (const nonMech of [
    aero(0, false),
    vehicle,
    { ...vehicle, unitType: undefined },
    { ...state(), unitType: UnitType.PROTOMECH },
  ]) {
    const wounded = { ...nonMech, pilotWounds: 2 };
    expect(modifiers(wounded)).not.toContainEqual(['Pilot Wounds', 2]);
    expect(wounded.pilotWounds).toBe(2);
  }
});
