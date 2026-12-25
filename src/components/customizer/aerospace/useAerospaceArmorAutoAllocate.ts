import {
  useAerospaceStoreApi,
  type AerospaceStore,
} from '@/stores/useAerospaceStore';

import { useArmorAutoAllocate } from '../shared/useArmorAutoAllocate';
import { resolveAerospaceArmorBudget } from './useAerospaceArmorBudget';

const designFacts = (state: AerospaceStore) => ({
  id: state.id,
  unitType: state.unitType,
  tonnage: state.tonnage,
  subType: state.aerospaceSubType,
  isFixedWingSupport: state.isFixedWingSupport,
  techBase: state.techBase,
  techBaseMode: state.techBaseMode,
  chassisTechBase: state.chassisTechBase,
  motionType: state.motionType,
  structuralIntegrity: state.structuralIntegrity,
  armorType: state.armorType,
  smallCraftArmorType: state.smallCraftArmorType,
  smallCraftArmorTechBase: state.smallCraftArmorTechBase,
  armorTonnage: state.armorTonnage,
  usesBarArmor: state.usesBarArmor,
  barRating: state.barRating,
  barMaterialRating: state.barMaterialRating,
  armorTechRating: state.armorTechRating,
  armorTypeByArc: state.armorTypeByArc,
});

const canAutoAllocate = (state: AerospaceStore) =>
  resolveAerospaceArmorBudget(state).canAutoAllocate;

/** Spreads the paid armor over the arcs when the design has any to spread. */
export function useAerospaceArmorAutoAllocate(): () => void {
  return useArmorAutoAllocate(
    useAerospaceStoreApi(),
    designFacts,
    canAutoAllocate,
  );
}
