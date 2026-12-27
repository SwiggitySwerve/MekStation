import { createNewUnitStore } from '@/stores/useUnitStore';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

/** A dirty 50 t BattleMech draft named Old Chassis OLD-1. */
export function mechStore(id: string) {
  const store = createNewUnitStore({
    id,
    name: 'Old Chassis OLD-1',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  store.setState({ chassis: 'Old Chassis', model: 'OLD-1', isModified: true });
  return store;
}

/** A 60 t Carrier C whose negative crew size cannot be serialized. */
export function invalidVehicleStore(id: string) {
  const store = createVehicleStore(
    createDefaultVehicleState({
      id,
      name: 'Carrier C',
      tonnage: 60,
      techBase: TechBase.INNER_SPHERE,
      unitType: UnitType.VEHICLE,
    }),
  );
  store.setState({ crewSize: -1 });
  return store;
}
