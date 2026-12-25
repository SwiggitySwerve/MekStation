/**
 * The composer forecast must keep hydrated crew modifiers when it adds
 * environmental ones. MegaMek 48fcb2f64 ComputeAttackerToHitMods.java:425-441
 * prices aerospace pilot hits and vehicle commander hits independently of the
 * local BattleMech `rangedPenaltyPerWound` default (CAMPAIGN-HOUSE-RULES.md:21).
 */
import { describe, expect, it } from '@jest/globals';

import type { IGameSession, IGameUnit } from '@/types/gameplay';
import type { RangedRules } from '@/types/gameplay/HouseRules';

import {
  buildWeaponAttackSession,
  makeGrid,
  makeMediumLaser,
} from '@/engine/__tests__/attackSessionFixtures';
import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { Facing, GameSide } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { weaponStatusForAttack } from '@/utils/gameplay/combatProjection.committedAttack';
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
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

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

/** A fighter fires only at what it flew over: here e1 at (0,-2), heading
 * north (ComputeToHitIsImpossible.java:940-1110). */
function flownPast(session: IGameSession): IGameSession {
  const fighter = session.currentState.units.p1;
  if (fighter.combatState?.kind !== 'aero') return session;
  const track = [0, -1, -2, -3].map((r) => ({ q: 0, r }));
  const currentState: IGameSession['currentState'] = {
    ...session.currentState,
    units: {
      ...session.currentState.units,
      p1: {
        ...fighter,
        position: { q: 0, r: -3 },
        combatState: {
          kind: 'aero',
          state: {
            ...fighter.combatState.state,
            flight: {
              path: track,
              facings: track.map(() => Facing.North),
              straightHexes: 3,
              thrust: 0,
              thrustInOneHex: 0,
              descent: 0,
            },
          },
        },
      },
    },
  };
  stampFoldRevision(currentState, session.events);
  return { ...session, currentState };
}

function composerForecast(family: Family, rangedPenaltyPerWound: 0 | 1) {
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
  const session = flownPast({
    ...built,
    currentState: { ...built.currentState, rangedRules },
  });
  const unit = session.currentState.units.p1;
  const { forecasts, focusedCombat } = projectComposerAssignments(
    {
      focusedTargetId: 'e1',
      composedTwist: null,
      assignments: [{ weaponId: laser.id, targetId: 'e1' }],
    },
    {
      active: true,
      attackerId: 'p1',
      unit,
      session,
      grid: makeGrid(8),
      weapons: [
        weaponStatusForAttack(buildWeaponAttacks([laser.id], [laser])[0], unit),
      ],
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    },
  );
  return {
    finalToHit: forecasts.get(laser.id)?.finalToHit,
    modifiers: focusedCombat?.weaponRangeOptions[0]?.toHitModifiers ?? [],
  };
}

function valuesNamed(
  row: ReturnType<typeof composerForecast>,
  name: string,
): readonly number[] {
  return row.modifiers
    .filter((modifier) => modifier.name === name)
    .map((modifier) => modifier.value);
}

describe('composer forecast crew and environment modifiers', () => {
  // Gunnery 4 at short range; heavy rain +1; rain specialist -1. A fighter
  // also pays +2 for its strike (ComputeAeroAttackerToHitMods.java:225-290).
  it.each([
    {
      family: 'fighter',
      penalty: 0,
      crew: 'Aerospace Pilot Hits',
      value: 2,
      tn: 8,
    },
    {
      family: 'fighter',
      penalty: 1,
      crew: 'Aerospace Pilot Hits',
      value: 2,
      tn: 8,
    },
    { family: 'tank', penalty: 0, crew: 'Commander Hit', value: 1, tn: 5 },
    { family: 'tank', penalty: 1, crew: 'Commander Hit', value: 1, tn: 5 },
  ] as const)(
    'keeps the $family $crew with rangedPenaltyPerWound $penalty',
    ({ family, penalty, crew, value, tn }) => {
      const row = composerForecast(family, penalty);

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
      const row = composerForecast('mech', penalty);

      expect(valuesNamed(row, 'Pilot Wounds')).toEqual(wounds);
      expect(valuesNamed(row, 'Aerospace Pilot Hits')).toEqual([]);
      expect(valuesNamed(row, 'Precipitation')).toEqual([1]);
      expect(valuesNamed(row, 'Environmental Specialist (Rain)')).toEqual([-1]);
      expect(row.finalToHit).toBe(tn);
    },
  );
});
