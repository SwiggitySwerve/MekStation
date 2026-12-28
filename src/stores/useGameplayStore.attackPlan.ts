import type { SetFn } from './useGameplayStore.combatFlowTypes';

export function togglePlannedWeaponLogic(weaponId: string, set: SetFn): void {
  set((state) => {
    const current = state.attackPlan.selectedWeapons;
    const next = current.includes(weaponId)
      ? current.filter((id) => id !== weaponId)
      : [...current, weaponId];
    return {
      attackPlan: { ...state.attackPlan, selectedWeapons: next },
    };
  });
}

export function clearAttackPlanLogic(set: SetFn): void {
  set((state) => ({
    attackPlan: {
      targetUnitId: null,
      selectedWeapons: [],
      weaponModeError: null,
    },
    ui: { ...state.ui, targetUnitId: null },
  }));
}
