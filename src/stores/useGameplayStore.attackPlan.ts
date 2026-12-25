import { GamePhase } from '@/types/gameplay';

import type { GetFn, SetFn } from './useGameplayStore.combatFlowTypes';

import { finishCommit } from './useGameplayStore.attackIntent';
import { allowIntentInPhase } from './useGameplayStore.phaseGuard';

export function setAttackTargetLogic(unitId: string | null, set: SetFn): void {
  set((state) => ({
    attackPlan: { ...state.attackPlan, targetUnitId: unitId },
    ui: { ...state.ui, targetUnitId: unitId },
  }));
}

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

/**
 * Apply the planned attack via the interactive session (emits
 * `AttackDeclared` + `AttackLocked`) and clear the plan. No-op when
 * any required slice is missing.
 */
export function commitAttackLogic(get: GetFn, set: SetFn): void {
  const { interactiveSession, attackPlan, session, ui } = get();
  if (
    !interactiveSession ||
    !ui.selectedUnitId ||
    !attackPlan.targetUnitId ||
    attackPlan.selectedWeapons.length === 0
  ) {
    return;
  }
  const currentPhase =
    session?.currentState.phase ?? interactiveSession.getState().phase;
  if (
    !allowIntentInPhase({
      currentPhase,
      requiredPhase: GamePhase.WeaponAttack,
      intent: 'attack',
    })
  ) {
    return;
  }

  interactiveSession.applyAttack(
    ui.selectedUnitId,
    attackPlan.targetUnitId,
    attackPlan.selectedWeapons,
    get().weaponModesByUnitId[ui.selectedUnitId] ?? {},
  );

  finishCommit(interactiveSession, set);
}
