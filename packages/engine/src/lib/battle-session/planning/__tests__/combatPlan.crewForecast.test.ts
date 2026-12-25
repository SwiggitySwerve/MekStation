/**
 * The panel forecast must keep hydrated crew modifiers when it adds
 * environmental ones. MegaMek 48fcb2f64 ComputeAttackerToHitMods.java:425-441
 * prices aerospace pilot hits and vehicle commander hits independently of the
 * local BattleMech `rangedPenaltyPerWound` default (CAMPAIGN-HOUSE-RULES.md:21).
 */
import { describe, expect, it } from '@jest/globals';

import type { IGameSession, IGameUnit } from '@/types/gameplay';
import type { RangedRules } from '@/types/gameplay/HouseRules';

import {
  buildWeaponAttackSession,
  makeMediumLaser,
} from '@/engine/__tests__/attackSessionFixtures';
import { forecastOptionsForAttackPlan } from '@/lib/battle-session/planning/combatPlan';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { Facing, GameSide } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import {
  createCriticalHitResolvedEvent,
  createPilotHitEvent,
} from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import {
  SAMPLE_AERO_INIT,
  SAMPLE_VEHICLE_INIT,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import {
  buildToHitForecast,
  weaponToForecastInput,
} from '@/utils/gameplay/toHit/forecast';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit/stateHydration';

const laser = makeMediumLaser('laser');
const rainSpecialist: Partial<IGameUnit> = {
  pilotSpas: ['env_specialist'],
  designatedEnvironment: 'rain',
};

const families = {
  mech: {},
  fighter: {
    unitType: UnitType.AEROSPACE,
    aerospaceInit: {
      ...SAMPLE_AERO_INIT,
      altitude: 2,
      airborneState: 'airborne',
    },
  },
  tank: {
    unitType: UnitType.VEHICLE,
    vehicleInit: {
      ...SAMPLE_VEHICLE_INIT,
      motionType: GroundMotionType.TRACKED,
      altitude: 0,
    },
  },
} satisfies Record<string, Partial<IGameUnit>>;

type Family = keyof typeof families;

function injure(session: IGameSession, family: Family): IGameSession {
  const header = {
    gameId: session.id,
    sequence: session.events.length,
    turn: session.currentState.turn,
    phase: session.currentState.phase,
    unitId: 'p1',
  };
  if (family === 'tank') {
    return appendEvent(
      session,
      createCriticalHitResolvedEvent({
        ...header,
        location: VehicleLocation.FRONT,
        slotIndex: 0,
        componentType: 'crew',
        componentName: 'commander_hit',
        effect: 'commander_hit',
        destroyed: false,
      }),
    );
  }
  return appendEvent(
    session,
    createPilotHitEvent({
      ...header,
      wounds: 2,
      totalWounds: 2,
      source: 'head_hit',
      consciousnessCheckRequired: false,
    }),
  );
}

function panelForecast(family: Family, rangedPenaltyPerWound: 0 | 1) {
  const built = injure(
    buildWeaponAttackSession({
      units: [
        {
          id: 'p1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.North,
          details: { ...rainSpecialist, ...families[family] },
        },
        {
          id: 'e1',
          side: GameSide.Opponent,
          position: { q: 0, r: -2 },
          facing: Facing.South,
        },
      ],
      environmentalConditions: createEnvironmentalConditions({
        precipitation: 'heavy_rain',
      }),
    }),
    family,
  );
  const rangedRules: RangedRules = {
    rangedPenaltyPerWound,
    hullDownCover: 'replace',
  };
  const session: IGameSession = {
    ...built,
    currentState: { ...built.currentState, rangedRules },
  };
  const unit = session.units.find((candidate) => candidate.id === 'p1');
  if (!unit) throw new Error('No attacker');
  const selected = {
    id: 'p1',
    unit,
    state: session.currentState.units.p1,
  };
  const attacker = buildWeaponAttackAttackerToHitState(
    selected.state,
    selected.unit.gunnery,
    { id: laser.id, name: laser.name },
    undefined,
  );
  const target = buildWeaponAttackTargetToHitState(
    session.currentState.units.e1,
    false,
  );
  const options = forecastOptionsForAttackPlan({
    isIndirectFire: false,
    selected,
    session,
    targetUnitId: 'e1',
  });
  const [row] = buildToHitForecast(
    attacker,
    target,
    [weaponToForecastInput(laser)],
    2,
    options,
  );
  return row;
}

function valuesNamed(
  row: ReturnType<typeof panelForecast>,
  name: string,
): readonly number[] {
  return row.modifiers
    .filter((modifier) => modifier.name === name)
    .map((modifier) => modifier.value);
}

describe('panel forecast crew and environment modifiers', () => {
  // Gunnery 4 at short range; heavy rain +1; rain specialist -1.
  it.each([
    {
      family: 'fighter',
      penalty: 0,
      crew: 'Aerospace Pilot Hits',
      value: 2,
      tn: 6,
    },
    {
      family: 'fighter',
      penalty: 1,
      crew: 'Aerospace Pilot Hits',
      value: 2,
      tn: 6,
    },
    { family: 'tank', penalty: 0, crew: 'Commander Hit', value: 1, tn: 5 },
    { family: 'tank', penalty: 1, crew: 'Commander Hit', value: 1, tn: 5 },
  ] as const)(
    'keeps the $family $crew with rangedPenaltyPerWound $penalty',
    ({ family, penalty, crew, value, tn }) => {
      const row = panelForecast(family, penalty);

      expect(valuesNamed(row, crew)).toEqual([value]);
      expect(valuesNamed(row, 'Pilot Wounds')).toEqual([]);
      expect(valuesNamed(row, 'Precipitation')).toEqual([1]);
      expect(valuesNamed(row, 'Environmental Specialist (Rain)')).toEqual([-1]);
      expect(row.finalToHit).toBe(tn);
    },
  );

  it.each([
    { penalty: 0, wounds: [] as number[], tn: 4 },
    { penalty: 1, wounds: [2], tn: 6 },
  ] as const)(
    'applies BattleMech pilot wounds only under rangedPenaltyPerWound $penalty',
    ({ penalty, wounds, tn }) => {
      const row = panelForecast('mech', penalty);

      expect(valuesNamed(row, 'Pilot Wounds')).toEqual(wounds);
      expect(valuesNamed(row, 'Aerospace Pilot Hits')).toEqual([]);
      expect(valuesNamed(row, 'Precipitation')).toEqual([1]);
      expect(valuesNamed(row, 'Environmental Specialist (Rain)')).toEqual([-1]);
      expect(row.finalToHit).toBe(tn);
    },
  );
});
