import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import type { IPSRResolutionOptions } from './modifierResolution';

import { pilotingFatigueModifier } from '../crewFatigue';
import { pilotSeatModifier } from '../crewSeats';
import {
  isDrivingQuadVee,
  isQuadVee,
  lostQuadVeeDrives,
} from '../movement/quadVee';
import { isRuntimeConversionInProgress } from '../movement/runtimeConversionMode';
import { destroyedSensorSlots } from '../sensorDamage';
import { weatherPilotingModifiers } from './weatherModifiers';

/** The unit facts `calculatePSRModifiers` reads, besides damage and skill. */
type IPsrUnitModifierInputs = Required<
  Pick<IPSRResolutionOptions, 'unitQuirks' | 'pilotAbilities' | 'isQuadMek'>
> &
  Pick<
    IPSRResolutionOptions,
    | 'neuralInterfaceActive'
    | 'neuralInterfaceMode'
    | 'hasDNICockpitMod'
    | 'isTripodMek'
    | 'motiveDamage'
    | 'destroyedLocations'
    | 'unitType'
    | 'pilotConscious'
    | 'gyroType'
    | 'cockpitType'
    | 'headSensorHits'
    | 'pilotSeatModifier'
    | 'weatherModifiers'
    | 'sprintedThisTurn'
    | 'fatigueModifier'
  >;

/**
 * The single builder of PSR modifier inputs: every roll, forecast and fall
 * reads the unit through it, in a session and in the simulation runner. The
 * unit state wins; the session unit, when there is one, fills what the state
 * leaves unset.
 */
export function buildPsrUnitModifierInputs(
  state: IUnitGameState,
  unit?: Partial<IGameUnit>,
): IPsrUnitModifierInputs {
  return {
    unitQuirks: state.unitQuirks ?? unit?.unitQuirks ?? [],
    pilotAbilities: state.abilities ?? unit?.abilities ?? [],
    neuralInterfaceActive: state.neuralInterfaceActive,
    neuralInterfaceMode: state.neuralInterfaceMode,
    hasDNICockpitMod: state.hasDNICockpitMod,
    // On tracks or wheels, or while it converts, a QuadVee has no legs to
    // steady it (QuadMek.java:328-331, QuadVee.java:488-497).
    isQuadMek:
      (state.isQuad ?? unit?.isQuad ?? false) &&
      !isDrivingQuadVee(state) &&
      !(isQuadVee(state) && isRuntimeConversionInProgress(state)),
    ...(isDrivingQuadVee(state)
      ? { motiveDamage: lostQuadVeeDrives(state) > 0 }
      : {}),
    isTripodMek: state.isTripod ?? unit?.isTripod,
    destroyedLocations: state.destroyedLocations,
    pilotConscious: state.pilotConscious,
    gyroType: state.gyroType ?? unit?.gyroType,
    unitType: state.unitType ?? unit?.unitType,
    cockpitType: state.cockpitType,
    ...(state.crewType ? { pilotSeatModifier: pilotSeatModifier(state) } : {}),
    ...(state.sprintedThisTurn ? { sprintedThisTurn: true } : {}),
    ...(state.crewFatigue
      ? { fatigueModifier: pilotingFatigueModifier(state) }
      : {}),
    ...(state.cockpitType !== undefined
      ? { headSensorHits: destroyedSensorSlots(state, 'head') }
      : {}),
    ...(state.pilotingWeather
      ? {
          weatherModifiers: weatherPilotingModifiers(
            state.pilotingWeather,
            state.abilities ?? unit?.abilities ?? [],
            state.designatedEnvironment,
            state.combatState?.kind === 'vehicle'
              ? state.combatState.state.motionType
              : undefined,
          ),
        }
      : {}),
  };
}
