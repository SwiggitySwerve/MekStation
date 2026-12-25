/**
 * Battle Armor Combat — squad damage-level helpers and the leg-attack damage
 * formula.
 *
 * These read the `IBASquadCombatState` / `ITrooperState` shape defined in
 * `CombatInterfaces.ts`, which co-exists with the `IBattleArmorCombatState`
 * shape of `BattleArmorCombatInterfaces.ts`.
 *
 * Vibroclaw attacks live beside this file (`vibroClawDispatch.ts`,
 * `vibroClaw.ts`). Swarming (attach, damage, coming off) is in `swarm.ts`,
 * `swarmState.ts`, `swarmDislodge.ts` and `swarmSession.ts`.
 */

import type { IBASquadCombatState } from '@/types/gameplay';

// =============================================================================
// §1 — Squad state helpers
// =============================================================================

/**
 * Return the number of troopers currently alive in the squad.
 * Dead troopers are retained at their index with `alive: false`; this counts
 * only those that are still fighting.
 */
export function getNumberActiveTroopers(state: IBASquadCombatState): number {
  let count = 0;
  for (const t of state.troopers) {
    if (t.alive) count++;
  }
  return count;
}

/**
 * Return true when less than 90% of the original squad size is alive.
 * Mirrors MegaMek `BattleArmor.getDamageLevel` DAMAGE_LIGHT threshold.
 *
 * `squadSize` is derived from `state.troopers.length` (the initial allocation
 * never shrinks — dead troopers are retained).
 */
export function isDmgLight(state: IBASquadCombatState): boolean {
  const squadSize = state.troopers.length;
  if (squadSize === 0) return false;
  return getNumberActiveTroopers(state) / squadSize < 0.9;
}

/**
 * Return true when less than 75% of the original squad size is alive.
 * Mirrors MegaMek `BattleArmor.getDamageLevel` DAMAGE_MODERATE threshold.
 */
export function isDmgModerate(state: IBASquadCombatState): boolean {
  const squadSize = state.troopers.length;
  if (squadSize === 0) return false;
  return getNumberActiveTroopers(state) / squadSize < 0.75;
}

// =============================================================================
// Leg-attack damage formula
// =============================================================================

/**
 * Squad loadout the leg-attack damage formula reads. A leg attack has no
 * per-weapon damage component.
 */
export interface IBALegAttackSquadDef {
  /** Squad-level vibroclaw count; each adds one flat point of damage. */
  readonly vibroClaws: number;
  /**
   * True when the squad has a Myomer Booster; adds 2 damage per trooper
   * counted.
   */
  readonly myomerBoosterActive: boolean;
}

/**
 * 4 points, plus the vibroclaws, plus 2 per `boostedTroopers` with a myomer
 * booster. The live caller counts the whole squad (MegaMek 48fcb2f64
 * LegAttackHandler.java:105-111).
 */
export function legAttackDamage(
  boostedTroopers: number,
  squadDef: IBALegAttackSquadDef,
): number {
  const vibroclawBonus = squadDef.vibroClaws > 0 ? squadDef.vibroClaws : 0;
  const myomerBonus = squadDef.myomerBoosterActive ? boostedTroopers * 2 : 0;

  return 4 + vibroclawBonus + myomerBonus;
}
