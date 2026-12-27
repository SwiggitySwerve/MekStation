/**
 * Unit Structure Store - Identity Actions
 *
 * Actions for setting unit identity fields:
 * name, chassis, clanName, model, mulId, year, rulesLevel
 */

import type { RulesLevel } from '@/types/enums/RulesLevel';
import type { UnitStore } from '@/unit-editor/unitState';
import type { SourceRulesLevel } from '@/utils/construction/unitTechnologyDecoder';

import { modifiedPatch } from '@/unit-editor/unitStoreIdentityActions';
import { frankenMekRefusal } from '@/utils/construction/frankenMek';
import {
  isStillUnofficial,
  mechRulesLevelPatch,
  type IRulesLevelSource,
} from '@/utils/serialization/unofficialRulesLevel';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { UnitSliceSetFn } from './unitSliceTypes';

import { frankenMekOffPatch } from './useUnitStructureStore.chassis';

export interface IdentityActions {
  setName: (name: string) => void;
  setChassis: (chassis: string) => void;
  setClanName: (clanName: string) => void;
  setModel: (model: string) => void;
  setMulId: (mulId: string) => void;
  setYear: (year: number) => void;
  setRulesLevel: (rulesLevel: RulesLevel) => void;
  pickRulesLevel: (choice: SourceRulesLevel) => void;
}

/** A rules level change; a level that allows no FrankenMek ends one
 * (Mek.java:557-563). */
function rulesLevelChange(
  state: UnitStore,
  patch: IRulesLevelSource,
): Partial<UnitStore> {
  const next = { ...state, ...patch } as UnitStore;
  const refusal = frankenMekRefusal({
    isOmni: false,
    rulesLevel: next.rulesLevel,
    unofficial: isStillUnofficial(next),
  });
  return {
    ...(patch as Partial<UnitStore>),
    ...(refusal ? frankenMekOffPatch(state) : {}),
    isModified: true,
    lastModifiedAt: Date.now(),
  };
}

export function createIdentityActions(set: UnitSliceSetFn): IdentityActions {
  return {
    setName: (name) => set(modifiedPatch({ name })),

    setChassis: (chassis) =>
      set((state) =>
        modifiedPatch({
          chassis,
          name: composeUnitName(chassis, state.model),
        }),
      ),

    setClanName: (clanName) => set(modifiedPatch({ clanName })),

    setModel: (model) =>
      set((state) =>
        modifiedPatch({ model, name: composeUnitName(state.chassis, model) }),
      ),

    setMulId: (mulId) => set(modifiedPatch({ mulId })),

    setYear: (year) => set(modifiedPatch({ year })),

    setRulesLevel: (rulesLevel) =>
      set((state) => rulesLevelChange(state, { rulesLevel })),

    pickRulesLevel: (choice) =>
      set((state) =>
        rulesLevelChange(state, mechRulesLevelPatch(state, choice)),
      ),
  };
}
