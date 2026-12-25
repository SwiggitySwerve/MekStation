/**
 * Unit Structure Store - Identity Actions
 *
 * Actions for setting unit identity fields:
 * name, chassis, clanName, model, mulId, year, rulesLevel
 */

import type { RulesLevel } from '@/types/enums/RulesLevel';
import type { UnitStore } from '@/unit-editor/unitState';
import type { SourceRulesLevel } from '@/utils/construction/unitTechnologyDecoder';

import { frankenMekRefusal } from '@/utils/construction/frankenMek';
import {
  isStillUnofficial,
  pickedRulesLevelPatch,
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
    setName: (name) =>
      set({
        name,
        isModified: true,
        lastModifiedAt: Date.now(),
      }),

    setChassis: (chassis) =>
      set((state) => ({
        chassis,
        name: composeUnitName(chassis, state.model),
        isModified: true,
        lastModifiedAt: Date.now(),
      })),

    setClanName: (clanName) =>
      set({
        clanName,
        isModified: true,
        lastModifiedAt: Date.now(),
      }),

    setModel: (model) =>
      set((state) => ({
        model,
        name: composeUnitName(state.chassis, model),
        isModified: true,
        lastModifiedAt: Date.now(),
      })),

    setMulId: (mulId) =>
      set({
        mulId,
        isModified: true,
        lastModifiedAt: Date.now(),
      }),

    setYear: (year) =>
      set({
        year,
        isModified: true,
        lastModifiedAt: Date.now(),
      }),

    setRulesLevel: (rulesLevel) =>
      set((state) => rulesLevelChange(state, { rulesLevel })),

    pickRulesLevel: (choice) =>
      set((state) =>
        rulesLevelChange(state, pickedRulesLevelPatch(state, choice)),
      ),
  };
}
