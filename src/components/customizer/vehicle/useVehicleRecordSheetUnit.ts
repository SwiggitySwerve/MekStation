import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';

import type { IVehicleRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';

import { useVehicleStore } from '@/stores/useVehicleStore';
import { selectVehicleBVState } from '@/utils/construction/vehicle/vehicleBVAdapter';

import { buildVehicleUnitObject } from './buildVehicleUnitObject';

/** Project the active vehicle store into the shared preview and export input. */
export function useVehicleRecordSheetUnit(): IVehicleRecordSheetUnitInput {
  const state = useVehicleStore(
    useShallow((s) => ({
      ...selectVehicleBVState(s),
      id: s.id,
      name: s.name,
      chassis: s.chassis,
      model: s.model,
      techBase: s.techBase,
      rulesLevel: s.rulesLevel,
      sourcePublication: s.sourcePublication,
      isSuperheavy: s.isSuperheavy,
      flankMP: s.flankMP,
      engineType: s.engineType,
      engineRating: s.engineRating,
      usesBarArmor: s.usesBarArmor,
      quirks: s.quirks,
      weaponQuirks: s.weaponQuirks,
    })),
  );
  return useMemo(() => buildVehicleUnitObject(state), [state]);
}
