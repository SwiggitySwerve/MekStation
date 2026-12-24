/**
 * The composed volley before it is fired (design D2/D6/D7): pure reducers over
 * the stored `IAttackIntentState` (`focusedTargetId` + `assignments` +
 * `composedTwist`), and the derived primary and secondary targets and
 * per-target groups. To-hit, heat and penalty values come from the rules
 * modules; there is no attack math here.
 */

import type {
  Facing,
  IAttackIntentState,
  IWeaponAssignment,
  WeaponFireMode,
} from '@/types/gameplay';
import type { AimedLocation } from '@/types/gameplay/CombatLocationTypes';
import type { VehicleTurret } from '@/utils/gameplay/vehicleTurretLifecycle';

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------

/** Empty composition: nothing focused, nothing assigned, no twist. */
export const INITIAL_ATTACK_INTENT_STATE: IAttackIntentState = {
  focusedTargetId: null,
  assignments: [],
  composedTwist: null,
};

// ---------------------------------------------------------------------------
// Reducers (pure)
// ---------------------------------------------------------------------------

/**
 * Focus an enemy as the working target (D6 target-first). Focusing never
 * changes assignments — it only routes subsequent weapon toggles.
 */
export function focusTargetReducer(
  state: IAttackIntentState,
  targetId: string | null,
): IAttackIntentState {
  if (state.focusedTargetId === targetId) return state;
  return { ...state, focusedTargetId: targetId };
}

/**
 * Toggle a weapon against the focused working target:
 * - not assigned anywhere → assign to the focused target (appended, so
 *   assignment order drives primary/secondary designation);
 * - assigned to the focused target → unassign;
 * - assigned to a DIFFERENT target → reassign to the focused target
 *   (drops to the end of the order — a reassigned weapon is the newest
 *   decision).
 * No-op when nothing is focused: the palette disables toggles without a
 * working target, but the reducer never guesses a target itself.
 */
export function toggleWeaponAssignmentReducer(
  state: IAttackIntentState,
  weaponId: string,
): IAttackIntentState {
  const focused = state.focusedTargetId;
  if (!focused) return state;

  const existing = state.assignments.find(
    (assignment) => assignment.weaponId === weaponId,
  );

  if (existing && existing.targetId === focused) {
    return {
      ...state,
      assignments: state.assignments.filter(
        (assignment) => assignment.weaponId !== weaponId,
      ),
    };
  }

  const withoutWeapon = state.assignments.filter(
    (assignment) => assignment.weaponId !== weaponId,
  );
  const next: IWeaponAssignment = existing
    ? { ...existing, targetId: focused }
    : { weaponId, targetId: focused };
  return { ...state, assignments: [...withoutWeapon, next] };
}

/** Undo just the latest declaration in progress. Focus, twist, and the
 * order of earlier shots stay intact even after targeting another unit.
 */
export function undoLastWeaponReducer(
  state: IAttackIntentState,
): IAttackIntentState {
  return state.assignments.length
    ? { ...state, assignments: state.assignments.slice(0, -1) }
    : state;
}

/** Set a multi-mode weapon's fire mode on its existing assignment. */
export function setAssignmentModeReducer(
  state: IAttackIntentState,
  weaponId: string,
  mode: WeaponFireMode,
): IAttackIntentState {
  const index = state.assignments.findIndex(
    (assignment) => assignment.weaponId === weaponId,
  );
  if (index === -1) return state;
  const assignments = state.assignments.map((assignment, i) =>
    i === index ? { ...assignment, mode } : assignment,
  );
  return { ...state, assignments };
}

/**
 * Set or clear the torso-twist intent (D7). The reducer stores the value
 * only — arc-feasibility recomputation is a derived concern (selectors and
 * the map read `composedTwist` live), so clearing the twist restores prior
 * gating exactly by construction.
 */
export function setComposedTwistReducer(
  state: IAttackIntentState,
  twist: Facing | null,
  turret?: VehicleTurret,
): IAttackIntentState {
  const key = turret === 'front' ? 'composedFrontTurret' : 'composedTwist';
  if ((state[key] ?? null) === twist) return state;
  return { ...state, [key]: twist };
}

/** Aim at one location of a target, or stop aiming at it. */
export function setAimedLocationReducer(
  state: IAttackIntentState,
  targetId: string,
  location: AimedLocation | null,
): IAttackIntentState {
  const { [targetId]: _dropped, ...others } = state.aimedLocations ?? {};
  return {
    ...state,
    aimedLocations: location ? { ...others, [targetId]: location } : others,
  };
}

/** Reset the whole composition (unit change, phase change, post-commit). */
export function clearAttackIntentReducer(): IAttackIntentState {
  return INITIAL_ATTACK_INTENT_STATE;
}

// ---------------------------------------------------------------------------
// Selectors (pure derivations — never stored)
// ---------------------------------------------------------------------------

/**
 * The volley's primary target: the FIRST assignment's target (per
 * `secondary-target-tracking`, consumed as-is). Null for an empty volley.
 */
export function selectPrimaryTargetId(
  state: IAttackIntentState,
): string | null {
  return state.assignments[0]?.targetId ?? null;
}

/** Target ids carrying at least one assignment, beyond the primary. */
export function selectSecondaryTargetIds(
  state: IAttackIntentState,
): readonly string[] {
  const primary = selectPrimaryTargetId(state);
  const seen = new Set<string>();
  for (const assignment of state.assignments) {
    if (assignment.targetId !== primary) seen.add(assignment.targetId);
  }
  return Array.from(seen);
}

/**
 * Assignments grouped per target, PRIMARY FIRST, secondaries in first-
 * assignment order — the shape the volley compiles down through (one
 * declaration group per target).
 */
export function selectVolleyGroups(state: IAttackIntentState): readonly {
  readonly targetId: string;
  readonly weaponIds: readonly string[];
  readonly modesByWeaponId: Readonly<Record<string, WeaponFireMode>>;
  readonly aimedLocation?: AimedLocation;
}[] {
  const order: string[] = [];
  const byTarget = new Map<
    string,
    { weaponIds: string[]; modes: Record<string, WeaponFireMode> }
  >();
  for (const assignment of state.assignments) {
    let group = byTarget.get(assignment.targetId);
    if (!group) {
      group = { weaponIds: [], modes: {} };
      byTarget.set(assignment.targetId, group);
      order.push(assignment.targetId);
    }
    group.weaponIds.push(assignment.weaponId);
    if (assignment.mode) group.modes[assignment.weaponId] = assignment.mode;
  }
  return order.map((targetId) => {
    const group = byTarget.get(targetId)!;
    const aimedLocation = state.aimedLocations?.[targetId];
    return {
      targetId,
      weaponIds: group.weaponIds,
      modesByWeaponId: group.modes,
      ...(aimedLocation && { aimedLocation }),
    };
  });
}
