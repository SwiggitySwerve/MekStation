import type { StoreApi } from 'zustand';

import type { IInfantryFieldGun } from '@/types/unit/InfantryInterfaces';
import type {
  InfantryFieldGunAssignment,
  InfantryStore,
} from '@/unit-editor/infantryState';

/** One more gun, as the editor adds it: no row in a source file. */
export function addGun(
  store: StoreApi<InfantryStore>,
  gun: IInfantryFieldGun,
): void {
  const { fieldGuns, setFieldGuns } = store.getState();
  setFieldGuns([
    ...fieldGuns,
    { ...gun, assignmentId: undefined, sourceRow: null },
  ]);
}

/** Takes away the guns that match. */
export function removeGuns(
  store: StoreApi<InfantryStore>,
  matches: (gun: InfantryFieldGunAssignment) => boolean,
): void {
  const { fieldGuns, setFieldGuns } = store.getState();
  setFieldGuns(fieldGuns.filter((gun) => !matches(gun)));
}
