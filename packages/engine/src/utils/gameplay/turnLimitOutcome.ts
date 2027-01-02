import {
  GamePhase,
  type GameSide,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import { battleSides, isFreeForAll, sidesStanding } from './battleSides';
import { unitsLeftTo } from './transport/passengers';

/** The `config.optionalRules` id: the side that dealt more damage wins at the turn limit. */
export const TURN_LIMIT_BY_DAMAGE = 'turn_limit_by_damage';

/**
 * In alternating play, every unit can act during the last numbered round.
 * Earlier recordings retain each original consumer's boundary.
 */
export function hasReachedTurnLimit(
  state: Pick<IGameState, 'turn' | 'phase' | 'sequencedTurns'>,
  turnLimit: number,
  legacyBoundary: 'enter' | 'after' = 'enter',
): boolean {
  if (!(turnLimit > 0) || state.turn < turnLimit) return false;
  if (state.turn > turnLimit) return true;
  return state.sequencedTurns
    ? state.phase === GamePhase.End
    : legacyBoundary === 'enter';
}

/**
 * The armor, internal structure and troopers a unit has left. Each family keeps
 * them where its damage lands; a 'Mech's rear structure keys mirror the front.
 */
function pointsLeft(unit: IUnitGameState): number {
  const sum = (points: object): number =>
    Object.values(points as Record<string, number>).reduce(
      (total, value) => total + Math.max(0, value),
      0,
    );
  const combat = unit.combatState;
  switch (combat?.kind) {
    case 'vehicle':
      return sum(combat.state.armor) + sum(combat.state.structure);
    case 'aero':
      return sum(combat.state.armorByArc) + Math.max(0, combat.state.currentSI);
    case 'proto':
      return (
        sum(combat.state.armorByLocation) +
        sum(combat.state.structureByLocation)
      );
    case 'platoon':
      return combat.state.survivingTroopers;
    case 'squad':
      // A trooper is one point of structure inside the suit's armor.
      return combat.state.troopers
        .filter((trooper) => trooper.alive)
        .reduce((total, trooper) => total + trooper.armorRemaining + 1, 0);
    default:
      return (
        sum(unit.armor) +
        sum(
          Object.fromEntries(
            Object.entries(unit.structure).filter(
              ([location]) => !location.endsWith('_rear'),
            ),
          ),
        )
      );
  }
}

/**
 * What the opening adds to the battle's first state: with the option, the
 * points each unit starts with, after any damage it deploys with.
 */
export function seedTurnLimitByDamage(
  optionalRules: readonly string[] | undefined,
  units: Readonly<Record<string, IUnitGameState>>,
): Pick<IGameState, 'pointsAtOpening'> {
  if (!optionalRules?.includes(TURN_LIMIT_BY_DAMAGE)) return {};
  return {
    pointsAtOpening: Object.fromEntries(
      Object.values(units).map((unit) => [unit.id, pointsLeft(unit)]),
    ),
  };
}

/**
 * Single owner of the turn-limit outcome: the result when a battle reaches
 * its turn limit with units still standing on both sides and no scenario
 * objective has decided it.
 *
 * MegaMek 48fcb2f64 resolves an expired game by victory points when the
 * scenario scores them, and otherwise ends it in a draw
 * (megamek/src/megamek/server/victory/VictoryHelper.java:122-127 and
 * :243-246; VictoryPointVictory.java:180-199 draws tied or scoreless VP).
 * MekStation battles keep no victory point tally
 * (`IVictoryConditionDef.victoryPoints` is never read), so the result is a
 * draw. Victory point resolution belongs here when that tally exists.
 *
 * MekStation's own option `TURN_LIMIT_BY_DAMAGE` instead gives the battle to
 * the side that lost the least armor, structure and troopers in this battle;
 * equal losses are a draw. A destroyed or departed unit counts what it lost,
 * not all it had. Surviving-unit counts never decide.
 */
export function resolveTurnLimitWinner(
  state: Pick<IGameState, 'units' | 'passengers' | 'below' | 'pointsAtOpening'>,
): GameSide | 'draw' {
  const start = state.pointsAtOpening;
  if (!start) return 'draw';
  const lost = (side: GameSide): number =>
    Object.values(unitsLeftTo(state)).reduce((total, unit) => {
      const atOpening = start[unit.id];
      return unit.side === side && atOpening !== undefined
        ? total + atOpening - pointsLeft(unit)
        : total;
    }, 0);
  // Of more than two sides, those that already left the fight cannot win it.
  const all = battleSides(state.units);
  const sides = isFreeForAll(all) ? sidesStanding(state) : all;
  const least = Math.min(...sides.map(lost));
  const [winner, ...level] = sides.filter((side) => lost(side) === least);
  return winner && level.length === 0 ? winner : 'draw';
}
