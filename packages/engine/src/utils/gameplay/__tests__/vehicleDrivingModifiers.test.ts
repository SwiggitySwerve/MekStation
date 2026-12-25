/**
 * What a vehicle's driving roll takes from its driver's implant and from the
 * wind (MegaMek 48fcb2f64 Tank.java:1517-1525, VTOL.java:624-632,
 * PlanetaryConditions.java:383-389).
 */
import { describe, expect, it } from '@jest/globals';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  GameSide,
  type IGameUnit,
  type IUnitGameState,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { forecastPsrTargetNumber } from '../movement/movementCheckForecast';
import { createSkiddingPSR } from '../pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from '../pilotingSkillRolls/unitModifierInputs';
import { drivingTarget } from '../vehicleAirborneCrash';
import { createVehicleCombatState } from '../vehicleDamage';

function driver(
  motionType: GroundMotionType,
  overrides: Partial<IUnitGameState> = {},
) {
  const vehicle = createVehicleCombatState({
    unitId: 'v1',
    motionType,
    originalCruiseMP: 8,
    armor: {},
    structure: {},
  });
  const unit: IUnitGameState = {
    ...createMinimalUnitState('v1', GameSide.Player, { q: 0, r: 0 }),
    unitType: 'Vehicle',
    piloting: 5,
    combatState: { kind: 'vehicle', state: vehicle },
    ...overrides,
  };
  return { unit, vehicle };
}

const storm = (): Partial<IUnitGameState> => ({
  pilotingWeather: { precipitation: 'heavy_rain', wind: 'strong' },
});

const skidTarget = (
  motionType: GroundMotionType,
  overrides: Partial<IUnitGameState>,
) =>
  forecastPsrTargetNumber(createSkiddingPSR('v1', 0, 0), {
    state: driver(motionType, overrides).unit,
    unit: { id: 'v1', piloting: 5 } as IGameUnit,
    ground: null,
    optionalRules: undefined,
  });

describe('vehicle driving modifiers', () => {
  it.each([
    [['vdni'], undefined, 4],
    [['vdni'], false, 5],
    [['bvdni'], undefined, 5],
    [['vdni', 'bvdni'], undefined, 5],
  ])(
    'abilities %j with interface %s drive at %i',
    (abilities, neuralInterfaceActive, target) => {
      expect(
        drivingTarget(
          driver(GroundMotionType.TRACKED, {
            abilities,
            neuralInterfaceActive,
          }),
        ),
      ).toBe(target);
    },
  );

  it.each([
    [GroundMotionType.TRACKED, 5],
    [GroundMotionType.WHEELED, 5],
    [GroundMotionType.HOVER, 7],
    [GroundMotionType.VTOL, 7],
    [GroundMotionType.WIGE, 7],
  ])('a strong wind makes a %s vehicle roll %i', (motionType, target) => {
    expect(
      skidTarget(motionType, {
        pilotingWeather: { precipitation: 'none', wind: 'strong' },
      }),
    ).toBe(target);
  });

  it.each([
    [GroundMotionType.TRACKED, 5],
    [GroundMotionType.HOVER, 5],
    [GroundMotionType.VTOL, 6],
    [GroundMotionType.WIGE, 6],
  ])('a moderate wind makes a %s vehicle roll %i', (motionType, target) => {
    const gale = {
      pilotingWeather: { precipitation: 'none', wind: 'moderate' },
    } as const;
    expect(skidTarget(motionType, gale)).toBe(target);
    expect(drivingTarget(driver(motionType, gale))).toBe(target);
  });

  // Entity.java:9041-9043: the relief is for a VTOL or WiGE in the air.
  it.each([
    [0, 6],
    [2, 5],
  ])('a wind specialist at altitude %i rolls %i', (altitude, target) => {
    const { unit, vehicle } = driver(GroundMotionType.VTOL, {
      pilotingWeather: { precipitation: 'none', wind: 'moderate' },
      abilities: ['env_specialist'],
      designatedEnvironment: 'wind',
    });
    expect(drivingTarget({ unit, vehicle: { ...vehicle, altitude } })).toBe(
      target,
    );
  });

  // Entity.java:9045-9049: a 'Mech, a unit in the air or a hovercraft.
  it.each([
    [GroundMotionType.VTOL, 0, 7],
    [GroundMotionType.VTOL, 2, 6],
    [GroundMotionType.WIGE, 0, 7],
    [GroundMotionType.WIGE, 1, 6],
    [GroundMotionType.HOVER, 0, 6],
  ])(
    'a wind specialist in a strong wind: %s at altitude %i rolls %i',
    (motionType, altitude, target) => {
      const { unit, vehicle } = driver(motionType, {
        pilotingWeather: { precipitation: 'none', wind: 'strong' },
        abilities: ['env_specialist'],
        designatedEnvironment: 'wind',
      });
      expect(drivingTarget({ unit, vehicle: { ...vehicle, altitude } })).toBe(
        target,
      );
    },
  );

  it.each(['mek', 'airmek'] as const)(
    'relieves a landed LandAirMech in %s mode of a strong wind',
    (conversionMode) => {
      const unit = {
        ...createMinimalUnitState('lam', GameSide.Player, { q: 0, r: 0 }),
        unitType: 'LandAirMech',
        conversionMode,
        pilotingWeather: { precipitation: 'none', wind: 'strong' },
        abilities: ['env_specialist'],
        designatedEnvironment: 'wind',
      } as IUnitGameState;
      expect(
        buildPsrUnitModifierInputs(unit, null).weatherModifiers?.at(-1)?.value,
      ).toBe(-1);
    },
  );

  // An AirMech moves as a WiGE (LandAirMek.java:608).
  it.each([
    ['moderate', 'mek', []],
    ['strong', 'mek', [['Strong wind', 1]]],
    ['moderate', 'airmek', [['Moderate wind', 1]]],
    ['strong', 'airmek', [['Strong wind', 2]]],
  ] as const)(
    'a %s wind on a LandAirMech in %s mode',
    (wind, conversionMode, lines) => {
      const unit = {
        ...createMinimalUnitState('lam', GameSide.Player, { q: 0, r: 0 }),
        unitType: 'LandAirMech',
        conversionMode,
        pilotingWeather: { precipitation: 'none', wind },
      } as IUnitGameState;
      expect(
        (buildPsrUnitModifierInputs(unit, null).weatherModifiers ?? []).map(
          ({ name, value }) => [name, value],
        ),
      ).toEqual(lines);
    },
  );

  // Extreme gravity, a landing, a skid's way out and shaking off a swarm all
  // start from this target (Entity.java:8982-9062).
  it.each<[GroundMotionType, Partial<IUnitGameState>, number]>([
    [GroundMotionType.TRACKED, storm(), 6],
    [GroundMotionType.HOVER, storm(), 8],
    [GroundMotionType.VTOL, storm(), 8],
    [GroundMotionType.HOVER, { ...storm(), abilities: ['allweather'] }, 5],
    [
      GroundMotionType.TRACKED,
      {
        ...storm(),
        abilities: ['env_specialist'],
        designatedEnvironment: 'rain',
      },
      5,
    ],
  ])('rain and a strong wind: %s with %j drives at %i', (motion, state, at) => {
    expect(drivingTarget(driver(motion, state))).toBe(at);
  });
});
