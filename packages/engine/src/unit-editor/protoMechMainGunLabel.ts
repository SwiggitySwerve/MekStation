import type { IProtoMechMountedEquipment } from '@/types/unit/PersonnelInterfaces';

import { ProtoMechLocation } from '@/types/construction/UnitLocation';

/**
 * Adds the main gun label the record sheet prints to an equipment change: the
 * first mount left in the Main Gun location, or none.
 */
export function withMainGunLabel<
  TPatch extends {
    readonly equipment: readonly IProtoMechMountedEquipment[];
  },
>(patch: TPatch): TPatch & { mainGunWeaponId: string | undefined } {
  return {
    ...patch,
    mainGunWeaponId: patch.equipment.find(
      (mount) => mount.location === ProtoMechLocation.MAIN_GUN,
    )?.equipmentId,
  };
}
