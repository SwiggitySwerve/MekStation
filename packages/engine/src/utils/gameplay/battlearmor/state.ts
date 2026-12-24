/**
 * Battle Armor Combat State
 *
 * Per-unit combat state carried by BA squads during a battle. Construction-
 * time BA data (`IBattleArmorUnit`) stays immutable — this module owns the
 * per-trooper armor pool, anti-mech attach state, and per-turn flags.
 */

import type {
  BattleArmorStealthKind,
  IBattleArmorCombatState,
  IBattleArmorTrooperState,
} from '@/types/gameplay';

import { itemAt } from '@/utils/indexed';

// =============================================================================
// Constructors
// =============================================================================

/**
 * Parameters to initialize a fresh BA combat state at battle start.
 */
interface ICreateBattleArmorCombatStateParams {
  readonly unitId: string;
  readonly squadSize: number;
  readonly armorPointsPerTrooper: number;
  readonly stealthKind?: BattleArmorStealthKind;
  readonly hasCamoSystem?: boolean;
  readonly hasMagneticClamp?: boolean;
  readonly hasVibroClaws?: boolean;
  readonly vibroClawCount?: number;
  readonly hasMyomerBooster?: true;
  readonly hasBodyLauncher?: true;
  readonly cannotClimbLegs?: true;
  readonly hasMagneticClaws?: true;
  readonly swarmDamage?: IBattleArmorCombatState['swarmDamage'];
  readonly jumpsOnBooster?: true;
  readonly fireResistant?: true;
  readonly motion?: 'vtol' | 'umu';
}

/**
 * Build a fresh `IBattleArmorCombatState` with every trooper alive at full
 * armor. Dead troopers are retained with `alive=false` as combat progresses;
 * initial state has all slots active.
 */
export function createBattleArmorCombatState(
  params: ICreateBattleArmorCombatStateParams,
): IBattleArmorCombatState {
  const troopers: IBattleArmorTrooperState[] = [];
  for (let i = 0; i < params.squadSize; i++) {
    troopers.push({
      alive: true,
      armorRemaining: params.armorPointsPerTrooper,
      equipmentDestroyed: [],
    });
  }
  return {
    unitId: params.unitId,
    squadSize: params.squadSize,
    troopers,
    swarmingUnitId: undefined,
    legAttackCommitted: false,
    mimeticActiveThisTurn: false,
    stealthKind: params.stealthKind ?? 'none',
    ...(params.hasCamoSystem && { hasCamoSystem: true }),
    hasMagneticClamp: params.hasMagneticClamp ?? false,
    hasVibroClaws: params.hasVibroClaws ?? false,
    vibroClawCount: params.vibroClawCount ?? 0,
    ...(params.hasMyomerBooster && { hasMyomerBooster: true }),
    ...(params.hasBodyLauncher && { hasBodyLauncher: true }),
    ...(params.cannotClimbLegs && { cannotClimbLegs: true }),
    ...(params.hasMagneticClaws && { hasMagneticClaws: true }),
    ...(params.swarmDamage && { swarmDamage: params.swarmDamage }),
    ...(params.jumpsOnBooster && { jumpsOnBooster: true }),
    ...(params.fireResistant && { fireResistant: true }),
    ...(params.motion && { motion: params.motion }),
    destroyed: false,
  };
}

// =============================================================================
// Accessors
// =============================================================================

/**
 * Count surviving troopers. One without armor left still fights: each has a
 * point of structure of his own (BattleArmor.java:818-823,1222-1235).
 * Used by squad-fire scaling, leg-attack damage, swarm damage, vibro-claw.
 */
export function getSurvivingTroopers(state: IBattleArmorCombatState): number {
  let count = 0;
  for (const t of state.troopers) {
    if (t.alive) {
      count++;
    }
  }
  return count;
}

/**
 * Return the indices of surviving troopers (for seeded-random selection).
 */
export function getSurvivingTrooperIndices(
  state: IBattleArmorCombatState,
): readonly number[] {
  const out: number[] = [];
  for (const [i, t] of state.troopers.entries()) {
    if (t.alive) {
      out.push(i);
    }
  }
  return out;
}

// =============================================================================
// Mutators (returning new state)
// =============================================================================

/**
 * Mark a trooper dead. Returns a new state.
 * Idempotent: calling on an already-dead trooper is a no-op.
 */
export function killTrooper(
  state: IBattleArmorCombatState,
  trooperIndex: number,
): IBattleArmorCombatState {
  if (trooperIndex < 0 || trooperIndex >= state.troopers.length) {
    return state;
  }
  const existing = itemAt(state.troopers, trooperIndex);
  if (!existing.alive) {
    return state;
  }
  const newTroopers = state.troopers.slice();
  newTroopers[trooperIndex] = {
    ...existing,
    alive: false,
    armorRemaining: 0,
  };
  const anyAlive = newTroopers.some((t) => t.alive && t.armorRemaining > 0);
  return {
    ...state,
    troopers: newTroopers,
    destroyed: !anyAlive,
  };
}

/**
 * Apply a specific armor delta to a trooper. Used by the damage pipeline
 * when a hit lands on a particular trooper. Negative `delta` reduces armor.
 * Never goes below 0 (caller handles overflow into trooper-kill).
 */
export function adjustTrooperArmor(
  state: IBattleArmorCombatState,
  trooperIndex: number,
  delta: number,
): IBattleArmorCombatState {
  if (trooperIndex < 0 || trooperIndex >= state.troopers.length) {
    return state;
  }
  const existing = itemAt(state.troopers, trooperIndex);
  const newArmor = Math.max(0, existing.armorRemaining + delta);
  const newTroopers = state.troopers.slice();
  newTroopers[trooperIndex] = {
    ...existing,
    armorRemaining: newArmor,
    alive: existing.alive && newArmor > 0,
  };
  const anyAlive = newTroopers.some((t) => t.alive && t.armorRemaining > 0);
  return {
    ...state,
    troopers: newTroopers,
    destroyed: !anyAlive,
  };
}

/**
 * Set the swarm-target id on the squad (null/undefined to clear).
 */
export function setSwarmTarget(
  state: IBattleArmorCombatState,
  targetUnitId: string | undefined,
): IBattleArmorCombatState {
  return { ...state, swarmingUnitId: targetUnitId };
}

/**
 * Set the mimetic-active flag (true when squad did NOT move this turn).
 */
export function setMimeticActive(
  state: IBattleArmorCombatState,
  active: boolean,
): IBattleArmorCombatState {
  return { ...state, mimeticActiveThisTurn: active };
}

/**
 * Set the leg-attack committed flag (toggled each turn).
 */
export function setLegAttackCommitted(
  state: IBattleArmorCombatState,
  committed: boolean,
): IBattleArmorCombatState {
  return { ...state, legAttackCommitted: committed };
}
