/**
 * Improved Magnetic Pulse (iATM IMP) rounds: what a launcher loaded with them
 * fires, and what their warheads do to a unit until the end of the turn after
 * they hit. The one owner for a player's battle, the simulator and the
 * computer. MegaMek 48fcb2f64 CLIATMHandler.java:929-1024,
 * MagneticPulseState.java:105-175, Entity.java:15375-15399.
 *
 * Not built: the energy weapons of a conventional infantry platoon going dead,
 * and double damage to a cybernetic platoon. The infantry weapon table does not
 * flag every energy weapon.
 */
import type {
  IAmmoSlotState,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';
import type { IToHitModifierDetail } from '@/types/gameplay/CombatAttackTypes';

import { findAvailableAmmoBin, iatmRound } from '../ammoTracking/state';
import { missileRackSize } from '../clusterWeapons/missileRack';
import { isImprovedATM } from '../clusterWeapons/streak';
import { isDropShipUnit } from '../unitFootprint';
import { tracksHeat } from './plasmaCannon';
import { withTargetHeat } from './targetHeat';

/** To-hit, MP, heat and interference step once for this many warheads. */
const WARHEADS_PER_STEP = 3;

/** High-explosive ranges (WeaponType.java:974-981). */
const IMP_RANGES = {
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
} as const;

type PulsedUnit = Pick<
  IUnitGameState,
  'impHits' | 'impHitsLastTurn' | 'combatState' | 'nonFusionEngine'
>;

/**
 * Ranges and damage, one point a missile, of an improved ATM whose next bin
 * holds these rounds; undefined for any other weapon or bin
 * (CLIATMHandler.java:76-78).
 */
export function impLoad(
  weapon: { readonly id: string; readonly name: string },
  ammoState: IUnitGameState['ammoState'],
): (typeof IMP_RANGES & { readonly damage: number }) | undefined {
  if (!isImprovedATM(weapon.id, weapon.name)) return undefined;
  const bin = findAvailableAmmoBin(ammoState ?? {}, weapon.name, weapon.id);
  const rack = missileRackSize(weapon.id, weapon.name);
  return bin && iatmRound(bin) === 'imp' && rack !== undefined
    ? { ...IMP_RANGES, damage: rack }
    : undefined;
}

/**
 * Warheads affecting a unit: this turn's and last turn's. A battle armor squad
 * counts the troopers disabled, the larger of the two (BattleArmor.java:927-937).
 */
function activeWarheads(unit: PulsedUnit): number {
  const now = unit.impHits ?? 0;
  const before = unit.impHitsLastTurn ?? 0;
  return unit.combatState?.kind === 'squad'
    ? Math.max(now, before)
    : now + before;
}

/** One step for every three warheads, at most 2, or 3 on a ProtoMech. */
function pulseSteps(unit: PulsedUnit): number {
  if (unit.combatState?.kind === 'squad') return 0;
  return Math.min(
    unit.combatState?.kind === 'proto' ? 3 : 2,
    Math.floor(activeWarheads(unit) / WARHEADS_PER_STEP),
  );
}

/** Troopers of a squad whose weapons the warheads have disabled. */
export function impDisabledTroopers(unit: PulsedUnit): number {
  return unit.combatState?.kind === 'squad' ? activeWarheads(unit) : 0;
}

/** The to-hit penalty on the unit's own attacks (ComputeAttackerToHitMods.java:262-266). */
export function impToHitModifiers(
  unit: PulsedUnit,
): readonly IToHitModifierDetail[] {
  const value = pulseSteps(unit);
  return value === 0
    ? []
    : [
        {
          name: 'Magnetic Pulse',
          value,
          source: 'other',
          description: `Improved magnetic pulse warheads: +${value}`,
        },
      ];
}

/** Walking and jumping MP lost; a unit without fusion power loses none. */
export function impMPLoss(unit: PulsedUnit): number {
  return unit.nonFusionEngine ? 0 : pulseSteps(unit);
}

/** Whether the unit's own hex is under hostile ECM (ComputeECM.java:508-514). */
export function isImpEcmAffected(unit: PulsedUnit): boolean {
  return (
    unit.combatState?.kind !== 'squad' &&
    activeWarheads(unit) >= WARHEADS_PER_STEP
  );
}

/**
 * The state after `warheads` missiles from `bin` landed on a unit: the count,
 * and a point of outside heat for every three on a fusion unit that tracks
 * heat. Any other round changes nothing. Platoons and DropShips are left out.
 */
export function withImpHits(
  state: IGameState,
  targetId: string,
  bin: Pick<IAmmoSlotState, 'weaponType'> | undefined,
  warheads: number,
): IGameState {
  const unit = state.units[targetId];
  if (!unit || !bin || iatmRound(bin) !== 'imp' || warheads <= 0) return state;
  if (unit.combatState?.kind === 'platoon' || isDropShipUnit(unit))
    return state;
  const before = unit.impHits ?? 0;
  const impHits =
    unit.combatState?.kind === 'squad'
      ? Math.max(activeWarheads(unit), warheads)
      : before + warheads;
  const heat =
    unit.nonFusionEngine || !tracksHeat(unit)
      ? 0
      : Math.floor(impHits / WARHEADS_PER_STEP) -
        Math.floor(before / WARHEADS_PER_STEP);
  return withTargetHeat(
    { ...state, units: { ...state.units, [targetId]: { ...unit, impHits } } },
    targetId,
    heat,
  );
}

/** The count at a turn boundary: this turn's hits become last turn's. */
export function nextTurnImpHits(
  unit: Pick<IUnitGameState, 'impHits' | 'impHitsLastTurn'>,
): Pick<IUnitGameState, 'impHits' | 'impHitsLastTurn'> {
  return unit.impHits || unit.impHitsLastTurn
    ? { impHits: 0, impHitsLastTurn: unit.impHits ?? 0 }
    : {};
}
