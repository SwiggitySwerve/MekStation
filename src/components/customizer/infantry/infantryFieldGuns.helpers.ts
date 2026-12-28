import { useCallback, useMemo, type ChangeEvent } from 'react';

import type { IFieldGunCatalogEntry } from '@/types/unit/InfantryInterfaces';
import type {
  InfantryFieldGunAssignment,
  InfantryState,
} from '@/unit-editor/infantryState';

import { isAvailableToUnit } from '@/stores/useEquipmentStore.filters';
import { useInfantryStore } from '@/stores/useInfantryStore';
import { calculatePlatoonStrength } from '@/unit-editor/infantryState';
import {
  buildFieldGun,
  fieldGunRuleFacts,
  fieldGunAvailability,
  findFieldGunById,
  maxFieldGuns,
  offeredFieldGuns,
  resolveFieldGunAssignmentIdentity,
  resolveMountedFieldGunEntry,
} from '@/utils/construction/infantry/fieldGuns';
import {
  infantryEditedEquipment,
  isInfantrySourceAmmo,
} from '@/utils/construction/infantry/infantrySourceMounts';

export interface InfantryFieldGunControls {
  fieldGuns: readonly InfantryFieldGunAssignment[];
  catalog: readonly IFieldGunCatalogEntry[];
  troopers: number;
  /** Troopers each gun takes, in the order of `fieldGuns`. */
  crews: readonly number[];
  /** The one type of the platoon's guns; none without guns or with several. */
  selectedType: IFieldGunCatalogEntry | undefined;
  maxCount: number;
  /** Where the stepper stops: guns taken away may always come back. */
  reachableCount: number;
  handleFieldGunType: (gunId: string) => void;
  handleFieldGunCount: (count: number) => void;
  handleRemoveFieldGun: (index: number) => void;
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

/** A gun the editor adds: it has no row in a source file. */
const newGun = (
  entry: IFieldGunCatalogEntry,
  rounds?: number,
): InfantryFieldGunAssignment => ({
  ...buildFieldGun(entry, rounds),
  sourceRow: null,
});

/** One more gun. It brings no bin while the platoon has one to spare. */
function addedGun(
  entry: IFieldGunCatalogEntry,
  guns: readonly InfantryFieldGunAssignment[],
  mountedInstallations: InfantryState['mountedInstallations'],
): InfantryFieldGunAssignment {
  const bins = infantryEditedEquipment({ mountedInstallations }, guns).filter(
    (row) => row.location === 'FIELD_GUNS' && isInfantrySourceAmmo(row),
  ).length;
  return newGun(entry, bins > guns.length ? 0 : undefined);
}

export function useInfantryFieldGunControls(
  readOnly: boolean,
): InfantryFieldGunControls {
  const fieldGuns = useInfantryStore((s) => s.fieldGuns);
  const setFieldGuns = useInfantryStore((s) => s.setFieldGuns);
  const setFieldGunAmmo = useInfantryStore((s) => s.setFieldGunAmmo);
  const troopers = useInfantryStore(calculatePlatoonStrength);
  const removed = useInfantryStore((s) => s.removedFieldGuns);
  const installations = useInfantryStore((s) => s.mountedInstallations);
  const year = useInfantryStore((s) => s.year);
  const techBase = useInfantryStore((s) => s.techBase);
  // The equipment list's year and technology filter, as it starts out.
  const catalog = useMemo(
    () =>
      offeredFieldGuns().filter((gun) =>
        isAvailableToUnit(fieldGunAvailability(gun), year, techBase),
      ),
    [year, techBase],
  );

  const facts = useMemo(() => fieldGuns.map(fieldGunRuleFacts), [fieldGuns]);
  // With no gun left, the last ones taken away still say what there was.
  const model = fieldGuns[0] ?? removed[0];
  const selectedType =
    model && new Set(facts.map((gun) => gun.type)).size <= 1
      ? resolveMountedFieldGunEntry({ id: model.weaponId, name: model.name })
      : undefined;
  const maxCount = selectedType
    ? maxFieldGuns(fieldGunRuleFacts(model!), troopers)
    : 0;
  const spares = useMemo(
    () =>
      removed.filter(
        (gun) => resolveFieldGunAssignmentIdentity(gun) === selectedType?.id,
      ),
    [removed, selectedType?.id],
  );
  const reachableCount = Math.max(maxCount, fieldGuns.length + spares.length);

  const handleFieldGunType = useCallback(
    (gunId: string) => {
      const entry = findFieldGunById(gunId);
      if (readOnly || !entry) return;
      const most = maxFieldGuns(fieldGunRuleFacts(newGun(entry)), troopers);
      // One gun the platoon cannot work still shows, with its error.
      const count = Math.max(1, Math.min(fieldGuns.length, most));
      setFieldGuns(Array.from({ length: count }, () => newGun(entry)));
    },
    [fieldGuns, readOnly, setFieldGuns, troopers],
  );

  const handleFieldGunCount = useCallback(
    (count: number) => {
      if (readOnly || !selectedType || !Number.isInteger(count)) return;
      // The limit holds back new guns; guns already there come down freely.
      const next = Math.max(0, Math.min(count, reachableCount));
      const kept = fieldGuns.slice(0, next);
      // Guns taken away come back first, so a count changed and changed back
      // gives the same platoon.
      const back = spares.slice(0, next - kept.length);
      const guns = [...kept, ...back];
      while (guns.length < next) {
        guns.push(addedGun(selectedType, guns, installations));
      }
      setFieldGuns(guns, [
        ...fieldGuns.slice(next),
        ...removed.filter((gun) => !back.includes(gun)),
      ]);
    },
    [
      fieldGuns,
      installations,
      reachableCount,
      readOnly,
      removed,
      selectedType,
      setFieldGuns,
      spares,
    ],
  );

  const handleRemoveFieldGun = useCallback(
    (index: number) => {
      if (!readOnly) {
        setFieldGuns(
          fieldGuns.filter((_, i) => i !== index),
          [fieldGuns[index]!, ...removed],
        );
      }
    },
    [fieldGuns, readOnly, removed, setFieldGuns],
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
    fieldGuns,
    catalog,
    troopers,
    crews: facts.map((gun) => gun.crew),
    selectedType,
    maxCount,
    reachableCount,
    handleFieldGunType,
    handleFieldGunCount,
    handleRemoveFieldGun,
    handleFieldGunAmmo,
  };
}
