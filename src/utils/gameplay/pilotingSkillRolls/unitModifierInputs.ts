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
  >;

/**
 * The single builder of PSR modifier inputs for a unit in a session. The
 * session's batched resolution (`resolveBatchedPsr`) and the movement
 * forecast (`projectMovementCheckForecast`) both read it. The unit state
 * wins; the session unit fills what the state leaves unset.
 */
export function buildPsrUnitModifierInputs(
  state: IUnitGameState,
  unit: IGameUnit,
): IPsrUnitModifierInputs {
  return {
    unitQuirks: state.unitQuirks ?? unit.unitQuirks ?? [],
    pilotAbilities: state.abilities ?? unit.abilities ?? [],
    neuralInterfaceActive: state.neuralInterfaceActive,
    neuralInterfaceMode: state.neuralInterfaceMode,
    hasDNICockpitMod: state.hasDNICockpitMod,
    isQuadMek: state.isQuad ?? unit.isQuad ?? false,
    isTripodMek: state.isTripod ?? unit.isTripod,
    destroyedLocations: state.destroyedLocations,
    unitType: state.unitType ?? unit.unitType,
    pilotConscious: state.pilotConscious,
  };
}
