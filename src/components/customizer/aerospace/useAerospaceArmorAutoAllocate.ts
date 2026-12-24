import { useCallback, useLayoutEffect, useRef } from 'react';
import { shallow } from 'zustand/vanilla/shallow';

import { useAerospaceStoreApi } from '@/stores/useAerospaceStore';

import { useCustomizerConfirmation } from '../dialogs/CustomizerConfirmationProvider';
import { resolveAerospaceArmorBudget } from './useAerospaceArmorBudget';

function armorTypeByArcEqual(
  current: Readonly<Record<string, number>> | undefined,
  requested: Readonly<Record<string, number>> | undefined,
): boolean {
  if (current === undefined || requested === undefined) {
    return current === requested;
  }
  return shallow(current, requested);
}

/**
 * Spreads the paid armor over the arcs. Points placed by hand are only
 * overwritten after a yes, and only while the design is still the one the
 * question was about.
 */
export function useAerospaceArmorAutoAllocate(): () => void {
  const storeApi = useAerospaceStoreApi();
  const committedStore = useRef(storeApi);
  useLayoutEffect(() => {
    committedStore.current = storeApi;
  }, [storeApi]);
  const { requestConfirmation } = useCustomizerConfirmation();
  return useCallback(() => {
    const currentState = storeApi.getState();
    if (!resolveAerospaceArmorBudget(currentState).canAutoAllocate) {
      return;
    }
    if (
      !Object.values(currentState.armorAllocation).some(
        (value) => (value ?? 0) > 0,
      )
    ) {
      currentState.autoAllocateArmor();
      return;
    }
    const requested = {
      id: currentState.id,
      unitType: currentState.unitType,
      tonnage: currentState.tonnage,
      subType: currentState.aerospaceSubType,
      isFixedWingSupport: currentState.isFixedWingSupport,
      techBase: currentState.techBase,
      techBaseMode: currentState.techBaseMode,
      chassisTechBase: currentState.chassisTechBase,
      motionType: currentState.motionType,
      structuralIntegrity: currentState.structuralIntegrity,
      armorType: currentState.armorType,
      smallCraftArmorType: currentState.smallCraftArmorType,
      smallCraftArmorTechBase: currentState.smallCraftArmorTechBase,
      armorTonnage: currentState.armorTonnage,
      usesBarArmor: currentState.usesBarArmor,
      barRating: currentState.barRating,
      barMaterialRating: currentState.barMaterialRating,
      armorTechRating: currentState.armorTechRating,
      armorTypeByArc: currentState.armorTypeByArc
        ? { ...currentState.armorTypeByArc }
        : undefined,
      allocation: { ...currentState.armorAllocation },
    };
    requestConfirmation({
      title: 'Auto-allocate armor?',
      message:
        'Auto-allocate will overwrite your current armor distribution. Continue?',
      confirmLabel: 'Auto-Allocate',
      isCurrent: () => {
        if (committedStore.current !== storeApi) return false;
        const current = committedStore.current.getState();
        return (
          current.id === requested.id &&
          current.unitType === requested.unitType &&
          current.tonnage === requested.tonnage &&
          current.aerospaceSubType === requested.subType &&
          current.isFixedWingSupport === requested.isFixedWingSupport &&
          current.techBase === requested.techBase &&
          current.techBaseMode === requested.techBaseMode &&
          current.chassisTechBase === requested.chassisTechBase &&
          current.motionType === requested.motionType &&
          current.structuralIntegrity === requested.structuralIntegrity &&
          current.armorType === requested.armorType &&
          current.smallCraftArmorType === requested.smallCraftArmorType &&
          current.smallCraftArmorTechBase ===
            requested.smallCraftArmorTechBase &&
          current.armorTonnage === requested.armorTonnage &&
          current.usesBarArmor === requested.usesBarArmor &&
          current.barRating === requested.barRating &&
          current.barMaterialRating === requested.barMaterialRating &&
          current.armorTechRating === requested.armorTechRating &&
          armorTypeByArcEqual(
            current.armorTypeByArc,
            requested.armorTypeByArc,
          ) &&
          shallow(current.armorAllocation, requested.allocation) &&
          resolveAerospaceArmorBudget(current).canAutoAllocate
        );
      },
      onConfirm: () => {
        const current = committedStore.current.getState();
        if (!resolveAerospaceArmorBudget(current).canAutoAllocate) return;
        current.autoAllocateArmor();
      },
    });
  }, [requestConfirmation, storeApi]);
}
