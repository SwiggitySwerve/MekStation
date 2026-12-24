import { useCallback, useLayoutEffect, useRef } from 'react';
import { shallow } from 'zustand/vanilla/shallow';

import { useVehicleStoreApi } from '@/stores/useVehicleStore';
import { selectVehicleBarMaterialRating } from '@/utils/construction/vehicle/editorArmor';

import { useCustomizerConfirmation } from '../dialogs/CustomizerConfirmationProvider';

/**
 * Spreads the paid armor over the locations the way MegaMekLab does. Points
 * placed by hand are only overwritten after a yes, and only while the design
 * is still the one the question was about.
 */
export function useVehicleArmorAutoAllocate(): () => void {
  const storeApi = useVehicleStoreApi();
  const committedStore = useRef(storeApi);
  useLayoutEffect(() => {
    committedStore.current = storeApi;
  }, [storeApi]);
  const { requestConfirmation } = useCustomizerConfirmation();
  return useCallback(() => {
    const state = storeApi.getState();
    if (
      !Object.values(state.armorAllocation).some((value) => (value ?? 0) > 0)
    ) {
      state.autoAllocateArmor();
      return;
    }
    const requested = {
      id: state.id,
      unitType: state.unitType,
      tonnage: state.tonnage,
      motionType: state.motionType,
      armorType: state.armorType,
      armorTonnage: state.armorTonnage,
      barRating: state.barRating,
      barMaterialRating: selectVehicleBarMaterialRating(state),
      armorTechRating: state.armorTechRating,
      usesBarArmor: state.usesBarArmor,
      isSuperheavy: state.isSuperheavy,
      turretType: state.turret?.type,
      secondaryTurretType: state.secondaryTurret?.type,
      allocation: { ...state.armorAllocation },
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
          current.motionType === requested.motionType &&
          current.armorType === requested.armorType &&
          current.armorTonnage === requested.armorTonnage &&
          current.barRating === requested.barRating &&
          selectVehicleBarMaterialRating(current) ===
            requested.barMaterialRating &&
          current.armorTechRating === requested.armorTechRating &&
          current.usesBarArmor === requested.usesBarArmor &&
          current.isSuperheavy === requested.isSuperheavy &&
          current.turret?.type === requested.turretType &&
          current.secondaryTurret?.type === requested.secondaryTurretType &&
          shallow(current.armorAllocation, requested.allocation)
        );
      },
      onConfirm: () => committedStore.current.getState().autoAllocateArmor(),
    });
  }, [requestConfirmation, storeApi]);
}
