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
});
