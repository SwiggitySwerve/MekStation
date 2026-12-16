/**
 * Unit Structure Store - Identity Actions
 *
 * Actions for setting unit identity fields:
 * name, chassis, clanName, model, mulId, year, rulesLevel
 */

import type { RulesLevel } from '@/types/enums/RulesLevel';

import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { UnitSliceSetFn } from './unitSliceTypes';

export interface IdentityActions {
  setName: (name: string) => void;
  setChassis: (chassis: string) => void;
  setClanName: (clanName: string) => void;
  setModel: (model: string) => void;
  setMulId: (mulId: string) => void;
  setYear: (year: number) => void;
  setRulesLevel: (rulesLevel: RulesLevel) => void;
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
      set({
        rulesLevel,
        isModified: true,
        lastModifiedAt: Date.now(),
      }),
  };
}
