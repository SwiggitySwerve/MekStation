import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import type { IPSRResolutionOptions } from './modifierResolution';

import { pilotingFatigueModifier } from '../crewFatigue';
import { pilotSeatModifier } from '../crewSeats';
import {
  isQuadVee,
  lostQuadVeeDrives,
  rollsOnDrives,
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
    | 'convertingNow'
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
  const drives = rollsOnDrives(state);
  const converting =
    isQuadVee(state) &&
    (state.convertedThisTurn === true || isRuntimeConversionInProgress(state));
  return {
    unitQuirks: state.unitQuirks ?? unit?.unitQuirks ?? [],
    pilotAbilities: state.abilities ?? unit?.abilities ?? [],
    neuralInterfaceActive: state.neuralInterfaceActive,
    neuralInterfaceMode: state.neuralInterfaceMode,
    hasDNICockpitMod: state.hasDNICockpitMod,
    // On its tracks or wheels a QuadVee has no legs to steady it
    // (QuadVee.java:491-499).
    isQuadMek: (state.isQuad ?? unit?.isQuad ?? false) && !drives,
    ...(drives ? { motiveDamage: lostQuadVeeDrives(state) > 0 } : {}),
    ...(converting ? { convertingNow: true } : {}),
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
