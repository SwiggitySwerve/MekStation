import type { TabManagerState } from '@/stores/useTabManagerStore';

/** @spec openspec/specs/multi-unit-tabs/spec.md */
import { createAndRegisterAerospace } from '@/stores/aerospaceStoreRegistry';
import { createAndRegisterBattleArmor } from '@/stores/battleArmorStoreRegistry';
import { createAndRegisterInfantry } from '@/stores/infantryStoreRegistry';
import { createAndRegisterProtoMech } from '@/stores/protoMechStoreRegistry';
import { createAndRegisterVehicle } from '@/stores/vehicleStoreRegistry';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';

import type { UnitSetup } from './NewTabModal.constants';

interface ICreateNewUnitArgs extends Pick<
  TabManagerState,
  'createTab' | 'addTab'
> {
  setup: UnitSetup;
  navigateToTab: (tabId: string) => void;
}

function registerStarter(
  setup: Exclude<UnitSetup, { unitType: UnitType.BATTLEMECH }>,
) {
  switch (setup.unitType) {
    case UnitType.VEHICLE:
    case UnitType.VTOL:
      return createAndRegisterVehicle({
        name: `New ${setup.tonnage}t Vehicle`,
        ...setup,
      }).getState();
    case UnitType.AEROSPACE:
    case UnitType.CONVENTIONAL_FIGHTER:
      return createAndRegisterAerospace({
        name: `New ${setup.tonnage}t Fighter`,
        tonnage: setup.tonnage,
        techBase: setup.techBase,
        safeThrust: setup.safeThrust,
        isConventional: setup.unitType === UnitType.CONVENTIONAL_FIGHTER,
      }).getState();
    case UnitType.BATTLE_ARMOR:
      return createAndRegisterBattleArmor(setup).getState();
    case UnitType.INFANTRY:
      return createAndRegisterInfantry({
        ...setup,
        chassis:
          setup.infantryMotive === InfantryMotive.FOOT
            ? 'Rifle Platoon'
            : 'Infantry Platoon',
      }).getState();
    case UnitType.PROTOMECH:
      return createAndRegisterProtoMech({
        chassis: `New ${setup.tonnage}t ProtoMech`,
        tonnage: setup.tonnage,
      }).getState();
  }
}

export function createNewUnitWithRouting({
  setup,
  createTab,
  addTab,
  navigateToTab,
}: ICreateNewUnitArgs): string {
  let id: string;
  if (setup.unitType === UnitType.BATTLEMECH) {
    id = createTab(setup.template);
  } else {
    const draft = registerStarter(setup);
    id = draft.id;
    addTab({
      id,
      name: draft.name,
      techBase: draft.techBase,
      unitType: draft.unitType,
      tonnage: 'tonnage' in draft ? draft.tonnage : 0,
    });
  }
  navigateToTab(id);
  return id;
}
