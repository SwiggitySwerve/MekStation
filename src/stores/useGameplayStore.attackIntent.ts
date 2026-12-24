/**
 * Commits the composed volley, or holds fire, from the gameplay store
 * (design D2). The volley itself is composed by
 * `lib/battle-session/planning/attackIntent`.
 */

import type { InteractiveSession } from '@/engine/GameEngine';
import type { IVolleyGroup } from '@/engine/InteractiveSession.actions.attack';
import type {
  IAttackLockedPayload,
  IGameplayUIState,
  IGameSession,
} from '@/types/gameplay';
import type { IHexAttackOrder } from '@/utils/gameplay/hexAttack';
import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks/types';
import type { VehicleTurret } from '@/utils/gameplay/vehicleTurretLifecycle';

import {
  INITIAL_ATTACK_INTENT_STATE,
  selectVolleyGroups,
} from '@/lib/battle-session/planning/attackIntent';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { isActivationComplete } from '@/utils/gameplay/gameSessionActivation';

import type {
  CombatFlowsSlice,
  GetFn,
  SetFn,
} from './useGameplayStore.combatFlowTypes';

import { InteractivePhase } from './useGameplayStore.helpers';
import { allowIntentInPhase } from './useGameplayStore.phaseGuard';

// ---------------------------------------------------------------------------
// Commit (compile-down to the preserved attackPlan contract — design D2)
// ---------------------------------------------------------------------------

/** Clear attack drafts and previews while retaining the current unit. */
export function clearAttackComposerState(
  ui: IGameplayUIState,
): Pick<
  CombatFlowsSlice,
  'attackIntent' | 'attackPlan' | 'validTargetIds' | 'hitChance' | 'ui'
> {
  return {
    attackIntent: INITIAL_ATTACK_INTENT_STATE,
    attackPlan: {
      targetUnitId: null,
      selectedWeapons: [],
      weaponModeError: null,
    },
    validTargetIds: [],
    hitChance: null,
    ui: {
      ...ui,
      targetUnitId: null,
      queuedWeaponIds: [],
    },
  };
}

/** Adopt a completed attack and release the tactical selection. */
export function finishCommit(
  interactiveSession: InteractiveSession,
  set: (
    update: (state: Pick<CombatFlowsSlice, 'ui'>) => Partial<CombatFlowsSlice>,
  ) => void,
): void {
  const gameOver = interactiveSession.isGameOver();
  set((state) => ({
    ...clearAttackComposerState({ ...state.ui, selectedUnitId: null }),
    session: interactiveSession.getSession(),
    interactivePhase: gameOver
      ? InteractivePhase.GameOver
      : InteractivePhase.SelectUnit,
  }));
}

/**
 * Whether a volley call settled the attacker's weapon activation: either it
 * appended the attacker's `AttackLocked`, or the attacker had already
 * completed its activation (the engine no-op the store always released).
 * A refused group appends only `AttackInvalid`, with no declaration and no
 * lock, so it is not settled.
 */
function isVolleySettled(
  before: IGameSession,
  after: IGameSession,
  attackerId: string,
): boolean {
  const attacker = before.currentState.units[attackerId];
  if (!attacker || isActivationComplete(attacker)) return true;
  return after.events
    .slice(before.events.length)
    .some(
      (event) =>
        event.type === GameEventType.AttackLocked &&
        (event.payload as IAttackLockedPayload).unitId === attackerId,
    );
}

/**
 * Apply a volley and settle the store. An accepted volley releases the
 * selection through `finishCommit`. A refused one adopts the engine's
 * session, so its `AttackInvalid` surfaces like any other rejection, and
 * leaves the shooter, target, twist and assignments in place for the
 * player to correct.
 */
function applyVolleyAndSettle(
  interactiveSession: InteractiveSession,
  attackerId: string,
  groups: readonly IVolleyGroup[],
  before: IGameSession,
  set: SetFn,
): void {
  interactiveSession.applyVolley(attackerId, groups);
  const after = interactiveSession.getSession();
  if (isVolleySettled(before, after, attackerId)) {
    finishCommit(interactiveSession, set);
    return;
  }
  set({ session: after });
}

/**
 * Fire: commit the whole composed volley atomically.
 *
 * Compile-down (D2): the composed twist declares through the existing
 * torso-twist path first (arcs at resolution match what the composer
 * gated against), then the volley declares one group per target — primary
 * first — through the session's volley path, which locks the attacker
 * once after the final group. A single-target volley is byte-equivalent
 * to the legacy `applyAttack` flow.
 *
 * No-op when any required slice is missing or the volley is empty (an
 * empty pass is the explicit Hold Fire action, not a silent commit).
 */
export function commitComposedVolleyLogic(get: GetFn, set: SetFn): void {
  const { interactiveSession, attackIntent, session, ui } = get();
  const attackerId = ui.selectedUnitId;
  if (
    !interactiveSession ||
    !attackerId ||
    attackIntent.assignments.length === 0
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

  // Capture before the twist: a refused volley keeps the twist intent, and
  // the engine ignores a repeat twist on the retry.
  const before = interactiveSession.getSession();
  if (attackIntent.composedTwist !== null) {
    interactiveSession.torsoTwist(attackerId, attackIntent.composedTwist);
  }
  if (attackIntent.composedFrontTurret != null) {
    interactiveSession.pivotTurret(
      attackerId,
      attackIntent.composedFrontTurret,
      'front',
    );
  }

  applyVolleyAndSettle(
    interactiveSession,
    attackerId,
    selectVolleyGroups(attackIntent),
    before,
    set,
  );
}

/**
 * Hold Fire: the explicit decline-to-attack action for an empty (or
 * abandoned) composition — ends the unit's weapon activation by locking
 * with no declarations, then clears the composition.
 */
export function holdFireLogic(get: GetFn, set: SetFn): void {
  const { interactiveSession, session, ui } = get();
  const attackerId = ui.selectedUnitId;
  if (!interactiveSession || !attackerId) return;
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

  applyVolleyAndSettle(
    interactiveSession,
    attackerId,
    [],
    interactiveSession.getSession(),
    set,
  );
}

/** Give the selected infantry's leg or swarm order and release it. */
export function commitAntiMekOrderLogic(
  get: GetFn,
  set: SetFn,
  targetId: string,
  attackType: PhysicalAttackType,
): void {
  const { interactiveSession, ui } = get();
  const attackerId = ui.selectedUnitId;
  if (!interactiveSession || !attackerId) return;
  const before = interactiveSession.getSession();
  interactiveSession.applyPhysicalAttack(attackerId, targetId, attackType);
  if (isVolleySettled(before, interactiveSession.getSession(), attackerId)) {
    finishCommit(interactiveSession, set);
  } else {
    set({ session: interactiveSession.getSession() });
  }
}

/**
 * Fire the selected unit's chosen weapons at a hex. It is released unless it
 * keeps firing: then it stays selected and starts a new draft.
 */
export function commitHexAttackLogic(
  get: GetFn,
  set: SetFn,
  order: IHexAttackOrder,
): void {
  const { interactiveSession, session } = get();
  if (!interactiveSession) return;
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
  interactiveSession.applyHexAttack(order);
  if (!order.keepsFiring) {
    finishCommit(interactiveSession, set);
    return;
  }
  set({
    session: interactiveSession.getSession(),
    attackIntent: INITIAL_ATTACK_INTENT_STATE,
  });
}
