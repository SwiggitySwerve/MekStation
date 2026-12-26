import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import type { IPSRResolutionOptions } from './modifierResolution';

import { pilotingFatigueModifier } from '../crewFatigue';
import { pilotSeatModifier } from '../crewSeats';
import { lostLocations } from '../legDamage';
import {
  isQuadVee,
  lostQuadVeeDrives,
  rollsOnDrives,
} from '../movement/quadVee';
import {
  isRuntimeConversionInProgress,
  normalizedConversionMode,
} from '../movement/runtimeConversionMode';
import { destroyedSensorSlots } from '../sensorDamage';
import { shockPilotingModifier } from '../tasers';
import { groundUnder, type IRollGround } from './ground';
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
    | 'unlikeLegsModifier'
    | 'headSensorHits'
    | 'pilotSeatModifier'
    | 'weatherModifiers'
    | 'sprintedThisTurn'
    | 'fatigueModifier'
    | 'shockModifier'
    | 'groundModifier'
  >;

/** How the wind meets the unit; an AirMech moves as a WiGE (LandAirMek.java:608). */
function windMover(state: IUnitGameState) {
  if (state.combatState?.kind === 'vehicle') {
    const { motionType, altitude = 0 } = state.combatState.state;
    return { motionType, aloft: altitude > 0 };
  }
  const airMech =
    !isQuadVee(state) &&
    normalizedConversionMode(state.conversionMode, { kind: 'lam' }) ===
      'airmek';
  return airMech
    ? {
        motionType: GroundMotionType.WIGE,
        aloft: (state.lamAirMekAltitude ?? 0) > 0,
        isMech: true,
      }
    : {};
}

/**
 * The single builder of PSR modifier inputs: every roll, forecast and fall
 * reads the unit through it, in a session and in the simulation runner. The
 * unit state wins; the session unit, when there is one, fills what the state
 * leaves unset. `ground` says where the roll is made, so no caller can leave
 * the ground out by accident.
 */
export function buildPsrUnitModifierInputs(
  state: IUnitGameState,
  ground: IRollGround,
  unit?: Partial<IGameUnit>,
): IPsrUnitModifierInputs {
  const groundModifier = groundUnder(
    state,
    ground,
    state.abilities ?? unit?.abilities ?? [],
  );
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
    ...(groundModifier ? { groundModifier } : {}),
    isTripodMek: state.isTripod ?? unit?.isTripod,
    destroyedLocations: lostLocations(state),
    pilotConscious: state.pilotConscious,
    gyroType: state.gyroType ?? unit?.gyroType,
    unitType: state.unitType ?? unit?.unitType,
    cockpitType: state.cockpitType,
    unlikeLegsModifier: state.unlikeLegsModifier,
    ...(state.crewType ? { pilotSeatModifier: pilotSeatModifier(state) } : {}),
    ...(state.sprintedThisTurn ? { sprintedThisTurn: true } : {}),
    ...(state.crewFatigue
      ? { fatigueModifier: pilotingFatigueModifier(state) }
      : {}),
    ...(shockPilotingModifier(state)
      ? { shockModifier: shockPilotingModifier(state) }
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
            windMover(state),
          ),
        }
      : {}),
  };
}
