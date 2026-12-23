import type { InteractiveSession } from '@/engine/GameEngine';
import type {
  IAttackPlan,
  IPlannedMovement,
} from '@/lib/battle-session/planning/plannedOrders';
import type {
  IAttackIntentState,
  IGameSession,
  IGameplayUIState,
  IWeaponStatus,
  WeaponFireMode,
} from '@/types/gameplay';

import type { InteractivePhase } from './useGameplayStore.helpers';

/**
 * Minimal slice of the gameplay store the combat-flow helpers need.
 */
export interface CombatFlowsSlice {
  session: IGameSession | null;
  interactiveSession: InteractiveSession | null;
  ui: IGameplayUIState;
  plannedMovement: IPlannedMovement | null;
  attackPlan: IAttackPlan;
  attackIntent: IAttackIntentState;
  weaponModesByUnitId: Record<string, Readonly<Record<string, WeaponFireMode>>>;
  unitWeapons: Record<string, readonly IWeaponStatus[]>;
  interactivePhase: InteractivePhase;
  validMovementHexes: readonly { q: number; r: number }[];
  validTargetIds: readonly string[];
  hitChance: number | null;
}

export type SetFn = {
  (partial: Partial<CombatFlowsSlice>): void;
  (fn: (state: CombatFlowsSlice) => Partial<CombatFlowsSlice>): void;
};

export type GetFn = () => CombatFlowsSlice;
