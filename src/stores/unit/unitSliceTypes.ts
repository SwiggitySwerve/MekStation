import type { UnitStore } from '@/unit-editor/unitState';

export type UnitSliceSetFn = (
  partial: Partial<UnitStore> | ((state: UnitStore) => Partial<UnitStore>),
) => void;

export type UnitSliceGetFn = () => UnitStore;
