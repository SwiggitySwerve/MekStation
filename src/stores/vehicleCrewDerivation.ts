/**
 * Derived vehicle crew at the editor's boundaries (STEP-4-ACCEPTANCE A): load,
 * restore and every store update write the one owner's result
 * (utils/construction/vehicle/crew.ts). It reads the catalog the same way the
 * status bar weighs mounts. While the crew cannot be derived (catalog not ready,
 * an unresolved mount) the state is left unchanged; nothing is invented.
 */
import type { StateCreator, StoreMutatorIdentifier } from 'zustand';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { IEquipmentItem } from '@/types/equipment';
import { deriveVehicleCrew } from '@/utils/construction/vehicle/crew';

import type { VehicleState } from './vehicleState';

export function resolveVehicleCrewEquipment(
  equipmentId: string,
  isAmmo?: boolean,
): IEquipmentItem | undefined {
  const lookup = getEquipmentLookupService();
  return lookup.isInitialized()
    ? lookup.getMountedById(equipmentId, isAmmo === true)
    : undefined;
}

export function withDerivedVehicleCrew<TState extends VehicleState>(
  state: TState,
): TState {
  const crew = deriveVehicleCrew(state, resolveVehicleCrewEquipment);
  return crew === null || crew === state.crewSize
    ? state
    : { ...state, crewSize: crew };
}

/**
 * Wrap a store creator so every update re-derives the crew from the current
 * facts (M19). Only `crewSize` is written after the update; modification flags
 * stay as the edit that triggered it left them.
 */
export function withCrewDerivedOnSet<
  TState extends VehicleState,
  Mis extends [StoreMutatorIdentifier, unknown][],
  Mos extends [StoreMutatorIdentifier, unknown][],
>(
  creator: StateCreator<TState, Mis, Mos, TState>,
): StateCreator<TState, Mis, Mos, TState> {
  return (set, get, api) => {
    const setAndDerive = (partial: never, replace?: never) => {
      (set as (partial: unknown, replace?: unknown) => void)(partial, replace);
      const state = get();
      const derived = withDerivedVehicleCrew(state);
      if (derived !== state)
        (set as (partial: Partial<TState>) => void)({
          crewSize: derived.crewSize,
        } as Partial<TState>);
    };
    return creator(setAndDerive as typeof set, get, api);
  };
}
