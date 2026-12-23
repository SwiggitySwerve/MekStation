import { useCallback, useMemo, type ChangeEvent } from 'react';

import type {
  IFieldGunCatalogEntry,
  InfantryMotive,
} from '@/types/unit/InfantryInterfaces';
import type { InfantryFieldGunAssignment } from '@/unit-editor/infantryState';

import {
  useInfantryStore,
  type InfantryStore,
} from '@/stores/useInfantryStore';
import {
  FIELD_GUN_CATALOG,
  buildFieldGun,
} from '@/utils/construction/infantry/fieldGuns';
import { FIELD_GUN_ALLOWED_MOTIVES } from '@/utils/construction/infantry/platoonComposition';

export interface InfantryFieldGunControls {
  canUseFieldGuns: boolean;
  fieldGuns: readonly InfantryFieldGunAssignment[];
  addedFieldGunIds: ReadonlySet<string>;
  catalog: readonly IFieldGunCatalogEntry[];
  handleAddFieldGun: (gunId: string) => void;
  handleRemoveFieldGun: (gun: InfantryFieldGunAssignment) => void;
  handleFieldGunAmmo: (
    idx: number,
    event: ChangeEvent<HTMLInputElement>,
  ) => void;
}

export function getFieldGunAssignmentRowKey(
  gun: InfantryFieldGunAssignment,
  index: number,
): string {
  return gun.assignmentId
    ? `assignment:${gun.assignmentId}`
    : `equipment:${gun.equipmentId}:${index}`;
}

export function removeInfantryFieldGunRow(
  gun: InfantryFieldGunAssignment,
  actions: Pick<InfantryStore, 'removeFieldGun' | 'removeFieldGunAssignment'>,
): void {
  if (gun.assignmentId) {
    actions.removeFieldGunAssignment(gun.assignmentId);
    return;
  }
  actions.removeFieldGun(gun.equipmentId);
}

export function useInfantryFieldGunControls(
  readOnly: boolean,
  infantryMotive: InfantryMotive,
): InfantryFieldGunControls {
  const fieldGuns = useInfantryStore((s) => s.fieldGuns);
  const addFieldGun = useInfantryStore((s) => s.addFieldGun);
  const removeFieldGun = useInfantryStore((s) => s.removeFieldGun);
  const removeFieldGunAssignment = useInfantryStore(
    (s) => s.removeFieldGunAssignment,
  );
  const setFieldGunAmmo = useInfantryStore((s) => s.setFieldGunAmmo);

  const addedFieldGunIds = useMemo(
    () => new Set(fieldGuns.map((gun) => gun.equipmentId)),
    [fieldGuns],
  );
  const canUseFieldGuns = FIELD_GUN_ALLOWED_MOTIVES.has(infantryMotive);

  const handleAddFieldGun = useCallback(
    (gunId: string) => {
      if (readOnly || !canUseFieldGuns) {
        return;
      }

      const entry = FIELD_GUN_CATALOG.find((gun) => gun.id === gunId);
      if (!entry || addedFieldGunIds.has(gunId)) {
        return;
      }

      addFieldGun(buildFieldGun(entry));
    },
    [addFieldGun, addedFieldGunIds, canUseFieldGuns, readOnly],
  );

  const handleRemoveFieldGun = useCallback(
    (gun: InfantryFieldGunAssignment) => {
      if (!readOnly) {
        removeInfantryFieldGunRow(gun, {
          removeFieldGun,
          removeFieldGunAssignment,
        });
      }
    },
    [readOnly, removeFieldGun, removeFieldGunAssignment],
  );

  const handleFieldGunAmmo = useCallback(
    (idx: number, event: ChangeEvent<HTMLInputElement>) => {
      if (!readOnly) {
        setFieldGunAmmo(idx, Number(event.target.value));
      }
    },
    [readOnly, setFieldGunAmmo],
  );

  return {
    canUseFieldGuns,
    fieldGuns,
    addedFieldGunIds,
    catalog: FIELD_GUN_CATALOG,
    handleAddFieldGun,
    handleRemoveFieldGun,
    handleFieldGunAmmo,
  };
}
