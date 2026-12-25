/**
 * Both windows use the existing physical event types. The incoming phase
 * edge identifies the window, even when recovering between declarations.
 */
import {
  GameEventType,
  GamePhase,
  MovementType,
  type IGameSession,
  type IGameState,
  type IPhaseChangedPayload,
  type IPhysicalAttackDeclaredPayload,
  type IUnitGameState,
} from '@/types/gameplay';

import type { PhysicalAttackType } from './physicalAttacks/types';

import { strikesBuildingThisTurn } from './buildingStrikeOrder';
import { hexDistance } from './hexMath';
import { isSmallUnit } from './infantry/identity';
import {
  BASE_ALLOWED_PHYSICAL_ATTACKS,
  getAllowedPhysicalAttackCount,
} from './physicalAttacks/actionCount';
import { gasAttackTypes } from './physicalAttacks/gasAttack';
import { calculateDodgeManeuverModifier } from './spaModifiers/abilityModifiers';
import { hasSPA, unitAbilityIds } from './spaModifiers/canonicalize';
import {
  getUnitOperability,
  isPhaseActivationEligible,
} from './unitOperability';

function physicalEntry(state: IGameState) {
  return state.turnEvents.findLast(
    (e) =>
      e.type === GameEventType.PhaseChanged &&
      (e.payload as IPhaseChangedPayload).toPhase === GamePhase.PhysicalAttack,
  );
}

/** What an activation order reads of a battle. A session is one. */
export interface IActivationSource {
  readonly currentState: IGameState;
  readonly events: IGameSession['events'];
  readonly units: readonly Pick<IGameSession['units'][number], 'id' | 'side'>[];
}

export function physicalWindowStart(state: IGameState): number {
  return state.sequencedTurns && state.phase === GamePhase.PhysicalAttack
    ? (physicalEntry(state)?.sequence ?? 0)
    : 0;
}

/** A host resolves a locked window as one command. Displacements during
 * that command cannot admit new attackers, even after rehydration. */
export function physicalResolutionStarted(
  session: Pick<IActivationSource, 'currentState' | 'events'>,
): boolean {
  const start = physicalWindowStart(session.currentState);
  return (
    start > 0 &&
    session.events.some(
      (event) =>
        event.sequence > start &&
        event.type === GameEventType.PhysicalAttackResolved,
    )
  );
}

export function entersEarlyPhysical(entry: IPhaseChangedPayload): boolean {
  return (
    entry.toPhase === GamePhase.PhysicalAttack &&
    entry.fromPhase === GamePhase.Movement
  );
}

export function isEarlyPhysical(state: IGameState): boolean {
  if (!state.sequencedTurns || state.phase !== GamePhase.PhysicalAttack)
    return false;
  const entry = physicalEntry(state);
  return !!entry && entersEarlyPhysical(entry.payload as IPhaseChangedPayload);
}

/**
 * An enemy a physical attack can reach: one hex away or in the unit's own hex
 * (PhysicalAttackAction.java:98). Each attack then sets its own limits.
 */
export function isAdjacentEnemy(
  unit: IUnitGameState,
  target: IUnitGameState | undefined,
): boolean {
  return (
    !!target &&
    target.side !== unit.side &&
    getUnitOperability(target).onField &&
    hexDistance(unit.position, target.position) <= 1
  );
}

export function movementAttack(
  unit: Pick<
    IUnitGameState,
    | 'combatState'
    | 'prone'
    | 'isStuck'
    | 'hexesMovedThisTurn'
    | 'movementThisTurn'
    | 'movedBackwardThisTurn'
    | 'usedMechanicalJumpBoosterThisTurn'
  >,
): 'charge' | 'dfa' | null {
  // Infantry.java:396-403 and ProtoMek.java:1024-1031: neither attack.
  if (isSmallUnit(unit) || unit.combatState?.kind === 'proto') return null;
  if (unit.prone || unit.isStuck || unit.hexesMovedThisTurn <= 0) return null;
  if (unit.movementThisTurn === MovementType.Run && !unit.movedBackwardThisTurn)
    return 'charge';
  if (
    unit.movementThisTurn === MovementType.Jump &&
    !unit.usedMechanicalJumpBoosterThisTurn
  )
    return 'dfa';
  return null;
}

export function canFightEarly(
  unit: Pick<IUnitGameState, 'abilities' | 'pilotSpas'>,
): boolean {
  return hasSPA(unitAbilityIds(unit), 'street_fighter');
}

/**
 * A working, standing 'Mech with Dodge Maneuver may dodge
 * (PhysicalDisplay.java:504, Entity.java:12118-12121, MegaMek 48fcb2f64a1b).
 */
export function canDodge(unit: IUnitGameState): boolean {
  return (
    !unit.prone &&
    !unit.shutdown &&
    calculateDodgeManeuverModifier(
      unitAbilityIds(unit),
      true,
      unit.unitType,
    ) !== null
  );
}

/** A charge, a death from above or a Street Fighter attack. */
function hasEarlyAttack(unit: IUnitGameState): boolean {
  return (
    !unit.isWithdrawing &&
    isPhaseActivationEligible(unit, GamePhase.PhysicalAttack) &&
    (!!movementAttack(unit) || canFightEarly(unit))
  );
}

/**
 * Leg attacks, swarm attacks and letting go are given in the weapon phase, as
 * the unit's only attack that turn (MegaMek 48fcb2f64,
 * ComputeToHitIsImpossible.java:1744-1779).
 */
export function isAntiMekOrder(type: PhysicalAttackType): boolean {
  return type === 'leg-attack' || type === 'swarm' || type === 'stop-swarm';
}

/** The phase a melee order of this type is given in. */
export function phaseOfMeleeOrder(type: PhysicalAttackType): GamePhase {
  return isAntiMekOrder(type)
    ? GamePhase.WeaponAttack
    : GamePhase.PhysicalAttack;
}

/** Artillery leaves a unit its other orders, but not an anti-'Mech attack. */
function shotAtHexThisTurn(state: IGameState, unitId: string): boolean {
  return state.turnEvents.some(
    ({ type, turn, actorId }) =>
      type === GameEventType.HexAttackDeclared &&
      turn === state.turn &&
      actorId === unitId,
  );
}

/** Whether the unit may give a melee order of this type in the current phase. */
export function physicalTypeAllowed(
  state: IGameState,
  unit: IUnitGameState,
  type: PhysicalAttackType,
): boolean {
  if (isAntiMekOrder(type))
    return (
      state.phase === GamePhase.WeaponAttack &&
      !shotAtHexThisTurn(state, unit.id)
    );
  if (state.phase === GamePhase.WeaponAttack) return false;
  if (!state.sequencedTurns) return true;
  return allowedInPhysicalWindow(
    isEarlyPhysical(state),
    movementAttack(unit),
    canFightEarly(unit),
    type,
  );
}

/** The scripted lesson and live commands share the same timing restrictions. */
export function allowedInPhysicalWindow(
  early: boolean,
  movement: ReturnType<typeof movementAttack>,
  streetFighter: boolean,
  type: PhysicalAttackType,
): boolean {
  if (type === 'charge' || type === 'dfa') return early && type === movement;
  // Picking a club up does not by itself open a window: a unit is offered it
  // only in a melee turn it takes anyway, so that 'Mechs standing in woods do
  // not stop every turn (participatesInPhysicalWindow).
  if (type === 'find-club') return !early;
  return !early || streetFighter;
}

/** A charge and a death from above need a hex between the two units. */
function reachesEarly(unit: IUnitGameState, enemy: IUnitGameState): boolean {
  return (
    isAdjacentEnemy(unit, enemy) &&
    (canFightEarly(unit) || hexDistance(unit.position, enemy.position) === 1)
  );
}

/**
 * A charge, Death From Above or Street Fighter attack with an enemy in reach:
 * what gets a unit into the window before shooting.
 */
export function hasEarlyAttackInReach(
  state: IGameState,
  unit: IUnitGameState,
): boolean {
  return (
    hasEarlyAttack(unit) &&
    Object.values(state.units).some((target) => reachesEarly(unit, target))
  );
}

/** Infantry's melee phase orders: a platoon's gas and a squad's vibro-claws. */
function hasMeleePhaseAttack(unit: IUnitGameState): boolean {
  return (
    gasAttackTypes(unitAbilityIds(unit)).length > 0 ||
    (unit.combatState?.kind === 'squad' &&
      unit.combatState.state.vibroClawCount > 0)
  );
}

export function participatesInPhysicalWindow(
  session: Pick<IActivationSource, 'currentState' | 'events'>,
  unit: IUnitGameState,
  early: boolean,
): boolean {
  const { currentState: state } = session;
  if (!state.sequencedTurns) return true;
  if (
    unit.isWithdrawing ||
    !isPhaseActivationEligible(unit, GamePhase.PhysicalAttack)
  )
    return false;
  // MegaMek resolves one physical phase, so a dodge must be open to a unit
  // while an early attack on it can still be answered, and it then is that
  // unit's melee for both windows.
  if (early && !hasEarlyAttack(unit)) {
    return (
      canDodge(unit) &&
      Object.values(state.units).some(
        (enemy) =>
          isAdjacentEnemy(unit, enemy) &&
          reachesEarly(enemy, unit) &&
          hasEarlyAttack(enemy),
      )
    );
  }
  if (early) return hasEarlyAttackInReach(state, unit);
  if (unit.isDodging || strikesBuildingThisTurn(state, unit.id)) return false;
  if (isSmallUnit(unit) && !hasMeleePhaseAttack(unit)) return false;
  const start = physicalWindowStart(state);
  if (
    session.events.some(
      (e) =>
        e.turn === state.turn &&
        e.sequence < start &&
        e.type === GameEventType.PhysicalAttackDeclared &&
        (e.payload as IPhysicalAttackDeclaredPayload).attackerId === unit.id,
    )
  )
    return false;
  return Object.values(state.units).some((target) =>
    isAdjacentEnemy(unit, target),
  );
}

export function physicalAttackLimit(
  state: IGameState,
  unit: IUnitGameState,
  legacyAbilities = unit.abilities,
): number {
  if (strikesBuildingThisTurn(state, unit.id)) return 0;
  if (isEarlyPhysical(state)) return BASE_ALLOWED_PHYSICAL_ATTACKS;
  return getAllowedPhysicalAttackCount(
    state.sequencedTurns ? unitAbilityIds(unit) : legacyAbilities,
  );
}
