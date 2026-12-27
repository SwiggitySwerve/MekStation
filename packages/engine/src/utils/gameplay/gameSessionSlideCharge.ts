/**
 * A unit struck by a skid: the unintended charge, the push out of the final
 * hex and the damage in groups.
 */
import {
  type Facing,
  FiringArc,
  GamePhase,
  type IGameSession,
  type IPendingPSR,
  type IPhysicalDisplacement,
  type IUnitGameState,
} from '@/types/gameplay';

import type { ISlideBattle } from './gameSessionSlideBattle';

import { shelterSessionBlows } from './buildingShelter';
import { buildDefaultComponentDamageState } from './componentDamage';
import { skillsInBattle } from './crewSeats';
import { struckInGroupsEvents } from './fallOnUnit';
import {
  createPhysicalAttackResolvedEvent,
  createPSRTriggeredEvent,
} from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { breakWallsOfShoves } from './gameSessionForcedWall';
import { arcToward, slideKindOf } from './gameSessionSlideUnits';
import { hexNeighbor } from './hexMath';
import { planShovedTerrainPSRs } from './movement/shovedTerrainPsrs';
import { type SlideConsequence } from './movement/skidSlide';
import {
  calculateChargeDamageToAttacker,
  calculateChargeDamageToTarget,
} from './physicalAttacks/damage';
import { splitPhysicalDamageIntoClusters } from './physicalAttacks/physicalHitTable';
import { createChargedPSR, createPushedAsidePSR } from './pilotingSkillRolls';
import { unitMass } from './unitFall';

/** Groups of damage on a unit from one side, through the damage owners. */
export function strikerFor({ unitId, grid, d6Roller }: ISlideBattle) {
  return (
    current: IGameSession,
    targetId: string,
    groups: readonly number[],
    arc: FiringArc,
    sourceId = unitId,
    table: 'kick' | 'normal' = 'normal',
  ): IGameSession =>
    struckInGroupsEvents(
      current,
      { targetId, sourceId, groups, arc, table },
      { d6Roller, grid },
    ).reduce(appendEvent, current);
}

/** The record of one unit charged or pushed, then its rolls and walls. */
export function appendShove(
  session: IGameSession,
  { unitId, grid, d6Roller }: ISlideBattle,
  targetId: string,
  outcome: {
    readonly roll: number;
    readonly toHitNumber: number;
    readonly hit: boolean;
    readonly displacements: readonly IPhysicalDisplacement[];
  },
): IGameSession {
  const event = createPhysicalAttackResolvedEvent({
    gameId: session.id,
    sequence: session.events.length,
    turn: session.currentState.turn,
    attackerId: unitId,
    targetId,
    attackType: 'charge',
    ...outcome,
  });
  let current = appendEvent(session, {
    ...event,
    phase: GamePhase.Movement,
  });
  for (const displacement of outcome.displacements) {
    const moved = current.currentState.units[displacement.unitId];
    if (!moved || moved.destroyed || slideKindOf(moved) !== 'mek') continue;
    const roster = current.units?.find(
      (entry) => entry.id === displacement.unitId,
    );
    const domino = createPushedAsidePSR(displacement);
    const psrs = [
      ...(domino ? [domino] : []),
      ...planShovedTerrainPSRs({
        grid,
        unit: {
          ...moved,
          unitType: moved.unitType ?? roster?.unitType,
          tonnage: moved.tonnage ?? roster?.tonnage,
        },
        displacement,
        attackerId: unitId,
        optionalRules: current.config?.optionalRules,
      }),
    ];
    for (const psr of psrs) {
      current = appendQueuedPsr(current, displacement.unitId, psr);
    }
  }
  return breakWallsOfShoves(current, {
    displacements: outcome.displacements,
    moverId: unitId,
    grid,
    d6Roller,
    phase: GamePhase.Movement,
  });
}

/** A piloting roll the struck unit rolls at the end of the phase. */
function appendQueuedPsr(
  session: IGameSession,
  unitId: string,
  psr: IPendingPSR,
): IGameSession {
  return appendEvent(
    session,
    createPSRTriggeredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      phase: GamePhase.Movement,
      unitId,
      reason: psr.reason,
      reasonCode: psr.reasonCode,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.triggerSource,
      basePilotingSkill: skillsInBattle(session, unitId).piloting,
    }),
  );
}

/** What a sliding unit deals when it hits `target`, and takes itself. */
export function slideChargeDamage(
  session: IGameSession,
  slider: IUnitGameState,
  target: IUnitGameState,
  hexesMoved: number,
): { readonly toTarget: number; readonly toSlider: number } {
  const input = {
    attackType: 'charge' as const,
    attackerTonnage: unitMass(slider, session.units),
    targetTonnage: unitMass(target, session.units),
    hexesMoved,
    pilotingSkill: slider.piloting ?? 5,
    componentDamage: buildDefaultComponentDamageState(),
  };
  return {
    toTarget: calculateChargeDamageToTarget(input),
    toSlider: calculateChargeDamageToAttacker(input),
  };
}

/**
 * The charge of a unit in the way: the record with its push, then on a hit
 * damage to both (TWGameManager.java:16037-16345). A building around the target
 * takes its part of each blow.
 */
export function appendCharge(
  session: IGameSession,
  battle: ISlideBattle,
  charge: Extract<SlideConsequence, { type: 'charge' }>,
  slid: { readonly direction: Facing; readonly hexesBefore: number },
  shove: readonly IPhysicalDisplacement[] | undefined,
): IGameSession {
  const strike = strikerFor(battle);
  const { unitId } = battle;
  const attacker = session.currentState.units[unitId]!;
  const target = session.currentState.units[charge.unitId]!;
  const from = hexNeighbor(charge.hex, ((slid.direction + 3) % 6) as Facing);
  // A vehicle strikes a standing 'Mech low (ChargeAttackAction.java:375-381).
  const table =
    slideKindOf(target) === 'mek' && !target.prone ? 'kick' : 'normal';
  const targetArc = arcToward(target, from);
  const ownArc = arcToward({ ...attacker, position: from }, charge.hex);
  const damage = slideChargeDamage(session, attacker, target, slid.hexesBefore);
  // Worked out before the push takes the target out of the building.
  const sheltered = charge.hit
    ? shelterSessionBlows(session, battle.grid, GamePhase.Movement, {
        targetId: charge.unitId,
        physicalAttack: 'charge',
        damages: splitPhysicalDamageIntoClusters(damage.toTarget),
      })
    : { session, damages: [] };
  let current = appendShove(sheltered.session, battle, charge.unitId, {
    roll: charge.roll,
    toHitNumber: charge.targetNumber ?? 0,
    hit: charge.hit,
    displacements: shove ?? [],
  });
  if (!charge.hit) return current;
  current = strike(
    current,
    unitId,
    splitPhysicalDamageIntoClusters(damage.toSlider),
    ownArc,
    charge.unitId,
  );
  current = strike(
    current,
    charge.unitId,
    sheltered.damages.filter((left) => left > 0),
    targetArc,
    unitId,
    table,
  );
  const struck = current.currentState.units[charge.unitId];
  return struck && !struck.destroyed && slideKindOf(struck) === 'mek'
    ? appendQueuedPsr(current, charge.unitId, createChargedPSR(charge.unitId))
    : current;
}
