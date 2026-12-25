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
import type {
  AimedLocation,
  CalledShot,
} from '@/types/gameplay/CombatLocationTypes';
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
  // A location of one target says nothing about another.
  const next: IWeaponAssignment = existing
    ? { ...withoutAim(existing), targetId: focused }
    : { weaponId, targetId: focused };
  return { ...state, assignments: [...withoutWeapon, next] };
}

function withoutAim({
  aim: _aim,
  call: _call,
  ...assignment
}: IWeaponAssignment): IWeaponAssignment {
  return assignment;
}

/** Call one assigned weapon's shot, which unaims it, or stop calling it. */
export function setWeaponCallReducer(
  state: IAttackIntentState,
  weaponId: string,
  call: CalledShot | null,
): IAttackIntentState {
  return {
    ...state,
    assignments: state.assignments.map((assignment) => {
      if (assignment.weaponId !== weaponId) return assignment;
      const plain = withoutAim(assignment);
      return call ? { ...plain, aim: null, call } : plain;
    }),
  };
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

/** Aim one assigned weapon, or with `null` fire it unaimed. */
export function setWeaponAimReducer(
  state: IAttackIntentState,
  weaponId: string,
  location: AimedLocation | null,
): IAttackIntentState {
  return {
    ...state,
    assignments: state.assignments.map((assignment) =>
      assignment.weaponId === weaponId
        ? {
            ...(location ? withoutAim(assignment) : assignment),
            aim: location,
          }
        : assignment,
    ),
  };
}

/** Where an assigned weapon is aimed: its own choice, else the target's. */
export function assignmentAim(
  state: IAttackIntentState,
  { targetId, aim }: IWeaponAssignment,
): AimedLocation | undefined {
  return aim === undefined
    ? state.aimedLocations?.[targetId]
    : (aim ?? undefined);
}

/** Aim all of a target's weapons at one location, or stop aiming at it. */
export function setAimedLocationReducer(
  state: IAttackIntentState,
  targetId: string,
  location: AimedLocation | null,
): IAttackIntentState {
  const { [targetId]: _dropped, ...others } = state.aimedLocations ?? {};
  return {
    ...state,
    assignments: state.assignments.map((assignment) =>
      // "No Aim" for the target leaves a called shot called.
      assignment.targetId === targetId && (location || !assignment.call)
        ? withoutAim(assignment)
        : assignment,
    ),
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

/** Every assigned target once, the primary first. */
export function selectTargetIds(state: IAttackIntentState): readonly string[] {
  return [...new Set(state.assignments.map(({ targetId }) => targetId))];
}

/** Target ids carrying at least one assignment, beyond the primary. */
export function selectSecondaryTargetIds(
  state: IAttackIntentState,
): readonly string[] {
  return selectTargetIds(state).slice(1);
}

/** The called shots of a target's group, when it has any. */
function groupCalls(
  state: IAttackIntentState,
  targetId: string,
): { calledShots?: Record<string, CalledShot> } {
  const calls = state.assignments.flatMap((a) =>
    a.targetId === targetId && a.call ? [[a.weaponId, a.call] as const] : [],
  );
  return calls.length ? { calledShots: Object.fromEntries(calls) } : {};
}

/** One aim for the group, or one for each weapon once any has its own. */
function groupAim(
  state: IAttackIntentState,
  targetId: string,
): {
  aimedLocation?: AimedLocation;
  aimedLocationsByWeaponId?: Record<string, AimedLocation>;
} {
  const assigned = state.assignments.filter((a) => a.targetId === targetId);
  if (assigned.every(({ aim }) => aim === undefined)) {
    const aimedLocation = state.aimedLocations?.[targetId];
    return aimedLocation ? { aimedLocation } : {};
  }
  const aims = assigned.flatMap((assignment) => {
    const aim = assignmentAim(state, assignment);
    return aim ? [[assignment.weaponId, aim] as const] : [];
  });
  return aims.length
    ? { aimedLocationsByWeaponId: Object.fromEntries(aims) }
    : {};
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
  /** In place of `aimedLocation` when a weapon has an aim of its own. */
  readonly aimedLocationsByWeaponId?: Readonly<Record<string, AimedLocation>>;
  readonly calledShots?: Readonly<Record<string, CalledShot>>;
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
    return {
      targetId,
      weaponIds: group.weaponIds,
      modesByWeaponId: group.modes,
      ...groupAim(state, targetId),
      ...groupCalls(state, targetId),
    };
  });
}
