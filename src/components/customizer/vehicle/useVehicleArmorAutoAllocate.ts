import {
  useVehicleStoreApi,
  type VehicleStore,
} from '@/stores/useVehicleStore';

import { useArmorAutoAllocate } from '../shared/useArmorAutoAllocate';

const designFacts = (state: VehicleStore) => ({
  id: state.id,
  unitType: state.unitType,
  tonnage: state.tonnage,
  motionType: state.motionType,
  armorType: state.armorType,
  armorTonnage: state.armorTonnage,
  barRating: state.barRating,
  barMaterialRating: state.barMaterialRating,
  armorTechRating: state.armorTechRating,
  usesBarArmor: state.usesBarArmor,
  isSuperheavy: state.isSuperheavy,
  turretType: state.turret?.type,
  secondaryTurretType: state.secondaryTurret?.type,
});

/** Spreads the paid armor over the locations the way MegaMekLab does. */
export function useVehicleArmorAutoAllocate(): () => void {
  return useArmorAutoAllocate(useVehicleStoreApi(), designFacts);
}
