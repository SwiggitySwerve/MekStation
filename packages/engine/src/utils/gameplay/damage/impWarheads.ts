/**
 * How many Improved Magnetic Pulse warheads work on a unit, and the MP they
 * take. Apart from `improvedMagneticPulse.ts`, because reading a finished
 * battle needs this and not the ammunition catalog.
 */
import type { IUnitGameState } from '@/types/gameplay';

/** To-hit, MP, heat and interference step once for this many warheads. */
export const WARHEADS_PER_STEP = 3;

export type PulsedUnit = Pick<
  IUnitGameState,
  'impHits' | 'impHitsLastTurn' | 'combatState' | 'nonFusionEngine'
>;

/**
 * Warheads affecting a unit: this turn's and last turn's. A battle armor squad
 * counts the troopers disabled, the larger of the two (BattleArmor.java:927-937).
 */
export function activeWarheads(unit: PulsedUnit): number {
  const now = unit.impHits ?? 0;
  const before = unit.impHitsLastTurn ?? 0;
  return unit.combatState?.kind === 'squad'
    ? Math.max(now, before)
    : now + before;
}

/** One step for every three warheads, at most 2, or 3 on a ProtoMech. */
export function pulseSteps(unit: PulsedUnit): number {
  if (unit.combatState?.kind === 'squad') return 0;
  return Math.min(
    unit.combatState?.kind === 'proto' ? 3 : 2,
    Math.floor(activeWarheads(unit) / WARHEADS_PER_STEP),
  );
}

/** Walking and jumping MP lost; a unit without fusion power loses none. */
export function impMPLoss(unit: PulsedUnit): number {
  return unit.nonFusionEngine ? 0 : pulseSteps(unit);
}
