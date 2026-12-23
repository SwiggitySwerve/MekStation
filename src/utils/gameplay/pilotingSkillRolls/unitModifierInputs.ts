import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import type { IPSRResolutionOptions } from './modifierResolution';

/** The unit facts `calculatePSRModifiers` reads, besides damage and skill. */
export type IPsrUnitModifierInputs = Required<
  Pick<IPSRResolutionOptions, 'unitQuirks' | 'pilotAbilities' | 'isQuadMek'>
> &
  Pick<
    IPSRResolutionOptions,
    | 'neuralInterfaceActive'
    | 'neuralInterfaceMode'
    | 'hasDNICockpitMod'
    | 'isTripodMek'
    | 'destroyedLocations'
    | 'unitType'
    | 'pilotConscious'
    | 'cockpitType'
    | 'headSensorHits'
  >;

/**
 * The single builder of PSR modifier inputs: every roll, forecast and fall
 * reads the unit through it, in a session and in the simulation runner. The
 * unit state wins; the session unit, when there is one, fills what the state
 * leaves unset. The gyro stays with the callers that already pass it.
 */
export function buildPsrUnitModifierInputs(
  state: IUnitGameState,
  unit?: IGameUnit,
): IPsrUnitModifierInputs {
  return {
    unitQuirks: state.unitQuirks ?? unit?.unitQuirks ?? [],
    pilotAbilities: state.abilities ?? unit?.abilities ?? [],
    neuralInterfaceActive: state.neuralInterfaceActive,
    neuralInterfaceMode: state.neuralInterfaceMode,
    hasDNICockpitMod: state.hasDNICockpitMod,
    isQuadMek: state.isQuad ?? unit?.isQuad ?? false,
    isTripodMek: state.isTripod ?? unit?.isTripod,
    destroyedLocations: state.destroyedLocations,
    pilotConscious: state.pilotConscious,
    unitType: state.unitType ?? unit?.unitType,
    cockpitType: state.cockpitType,
    ...(state.cockpitType !== undefined
      ? { headSensorHits: destroyedHeadSensors(state) }
      : {}),
  };
}

/** A head that is gone took its sensors with it. */
function destroyedHeadSensors(state: IUnitGameState): number {
  const headGone = state.destroyedLocations?.includes('head') ?? false;
  return (state.criticalSlotManifest?.head ?? []).filter(
    (slot) => slot.componentType === 'sensor' && (headGone || slot.destroyed),
  ).length;
}
