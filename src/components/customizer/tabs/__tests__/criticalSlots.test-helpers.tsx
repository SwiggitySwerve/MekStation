import { renderHook } from '@testing-library/react';
import React from 'react';

import { useCriticalSlotsTabLogic } from '@/components/customizer/tabs/CriticalSlotsTab.logic';
import { createNewUnitStore, UnitStoreContext } from '@/stores/useUnitStore';
import { singleLocationOptions } from '@/utils/construction/slotOperations/placementOptions';

type UnitStoreApi = ReturnType<typeof createNewUnitStore>;

/** The per-location offers for moving one mounted item, as the Loadout makes them. */
export function moveOptions(store: UnitStoreApi, instanceId: string) {
  const state = store.getState();
  return singleLocationOptions(
    state.equipment.find((item) => item.instanceId === instanceId)!,
    {
      ...state,
      equipment: state.equipment.filter(
        (item) => item.instanceId !== instanceId,
      ),
    },
  );
}

/** The editable critical slots tab logic over this store. */
export function openGrid(store: UnitStoreApi, selectedEquipmentId?: string) {
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(UnitStoreContext.Provider, { value: store }, children);
  return renderHook(
    () => useCriticalSlotsTabLogic({ readOnly: false, selectedEquipmentId }),
    { wrapper },
  );
}
