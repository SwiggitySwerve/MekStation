/**
 * A swarm attack through a battle: attaching and letting go after the melee
 * roll, the squad's damage each turn, and a jumping host shaking it off
 * (MegaMek 48fcb2f64). The host's fall is in `swarmDislodge.ts`.
 */

import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  GameEventType,
  MovementType,
  GamePhase,
  type CombatLocation,
  type IHexGrid,
  type IMovementDeclaredPayload,
  type IPhysicalAttackDeclaredPayload,
  type IPendingPSR,
  type IUnitGameState,
} from '@/types/gameplay';
import { getTransferCombatLocation } from '@/types/gameplay/CombatLocationHelpers';

import type { D6Roller } from '../diceTypes';

import { skillsInBattle } from '../crewSeats';
import { hardenedCriticalModifier } from '../damage';
import {
  createPSRResolvedEvent,
  createSwarmAttachedEvent,
  createSwarmDamageEvent,
} from '../gameEvents';
import { appendEvent } from '../gameSessionEvents';
import { appendPhysicalCriticalChecks } from '../gameSessionPhysicalCriticals';
import {
  appendPhysicalLocationDamage,
  resolvePhysicalLocationDamage,
} from '../gameSessionPhysicalLocationDamage';
import { damageGroups } from '../infantry/platoonFire';
import { fallWaterDepth } from '../movement/fallDrop';
import { effectiveSessionGrid } from '../sessionTerrain';
import { pilotingTargetFor } from '../unitFall';
import { getUnitOperability } from '../unitOperability';
import { swarmHitLocation, swarmHostId } from './swarm';
import { swarmDamage } from './swarmDamage';
import {
  appendSwarmEnd,
  dislodgeByJump,
  dislodgeFromDownedFlyers,
} from './swarmDislodge';
import { appendVehicleSwarmHit } from './swarmVehicle';

/** The record of a melee roll that attached a squad or let it go. */
export function appendSwarmOrderEvents<Log extends ICombatLog>(
  session: Log,
  attack: {
    readonly attackerId: string;
    readonly targetId: string;
    readonly attackType: string;
  },
  result: {
    readonly hit: boolean;
    readonly roll: number;
    readonly toHitNumber: number;
  },
): Log {
  if (!result.hit) return session;
  if (attack.attackType === 'stop-swarm') {
    return appendSwarmEnd(session, attack.attackerId, 'let_go');
  }
  if (attack.attackType !== 'swarm') return session;
  const { units, turn, phase } = session.currentState;
  const host = units[attack.targetId];
  // SwarmAttackHandler.java:58-68: one squad at a time, on a unit still there.
  if (
    !host ||
    !getUnitOperability(host).onField ||
    host.swarmedByUnitId !== undefined
  ) {
    return session;
  }
  return appendEvent(
    session,
    createSwarmAttachedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId: attack.attackerId,
      targetUnitId: attack.targetId,
      rollTotal: result.roll,
      targetNumber: result.toHitNumber,
    }),
  );
}

/** The attached squads, in the order the battle lists its units. */
function swarmers({ currentState }: ICombatLog) {
  return Object.values(currentState.units).flatMap((squad) => {
    const hostId = swarmHostId(squad);
    const host = hostId ? currentState.units[hostId] : undefined;
    return host ? [{ squad, host }] : [];
  });
}

/** One lot of swarm damage on the swarm table, recorded and applied. */
function appendSwarmHit<Log extends ICombatLog>(
  session: Log,
  hit: {
    readonly squadId: string;
    readonly hostId: string;
    readonly location: CombatLocation;
    readonly damage: number;
    readonly d6Roller: D6Roller;
  },
): Log {
  const { squadId, hostId, location, damage, d6Roller } = hit;
  const { units, turn } = session.currentState;
  const phase = GamePhase.WeaponAttack;
  const target = units[hostId];
  const current = appendEvent(
    session,
    createSwarmDamageEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId: squadId,
      targetUnitId: hostId,
      damage,
      locationLabel: location,
    }),
  );
  if (!target || damage <= 0) return current;
  return appendPhysicalLocationDamage({
    session: current,
    turn,
    unitId: hostId,
    sourceUnitId: squadId,
    d6Roller,
    phase,
    damageResult: resolvePhysicalLocationDamage(
      current,
      target,
      location,
      damage,
      d6Roller,
      null,
    ),
  });
}

/**
 * Each attached unit hits its host: an automatic hit on the swarm table. A
 * squad hits once and also earns a critical roll wherever it lands, even for no
 * damage (ComputeToHit.java:1239-1256, SwarmWeaponAttackHandler.java,
 * Mek.java:3014-3022). A platoon's fire lands in groups of 2, each with its own
 * location and no extra critical roll (InfantryWeaponHandler.java:100-119).
 * A vehicle takes its hits on its own table (`swarmVehicle.ts`).
 */
export function resolveSwarmDamage<Log extends ICombatLog>(
  session: Log,
  d6Roller: D6Roller,
  grid?: IHexGrid,
  /** Who flies, for a log without a roster. */
  flies?: (squadId: string) => boolean,
): Log {
  let current = session;
  // Letting go is the squad's only attack of the turn.
  const lettingGo = new Set(
    session.events.flatMap((event) => {
      if (
        event.type !== GameEventType.PhysicalAttackDeclared ||
        event.turn !== session.currentState.turn ||
        event.phase !== GamePhase.WeaponAttack
      ) {
        return [];
      }
      const order = event.payload as IPhysicalAttackDeclaredPayload;
      return order.attackType === 'stop-swarm' ? [order.attackerId] : [];
    }),
  );
  for (const { squad, host } of swarmers(session)) {
    if (lettingGo.has(squad.id)) continue;
    const { units } = current.currentState;
    const attacker = units[squad.id];
    const target = units[host.id];
    if (
      !attacker ||
      !target ||
      !getUnitOperability(attacker).canAct ||
      !getUnitOperability(target).onField
    ) {
      continue;
    }
    const platoon = attacker.combatState?.kind === 'platoon';
    const total = swarmDamage(attacker);
    for (const damage of platoon ? damageGroups(total, 2) : [total]) {
      const struck = current.currentState.units[host.id];
      if (!struck || !getUnitOperability(struck).onField) break;
      if (struck.combatState?.kind === 'vehicle') {
        current = appendVehicleSwarmHit(current, {
          squadId: squad.id,
          hostId: host.id,
          damage,
          critical: !platoon,
          d6Roller,
          grid,
        });
        continue;
      }
      const location = swarmHitLocation(d6Roller() + d6Roller());
      current = appendSwarmHit(current, {
        squadId: squad.id,
        hostId: host.id,
        location,
        damage,
        d6Roller,
      });
      if (platoon) continue;
      // Where that location was gone already, the roll passes inward with the
      // damage (Mek.java:3153-3167).
      let hit = location.replace('_rear', '') as CombatLocation;
      while (struck.destroyedLocations.includes(hit)) {
        const inward = getTransferCombatLocation(hit);
        if (!inward) break;
        hit = inward;
      }
      if (
        current.currentState.units[host.id]?.destroyedLocations.includes(hit)
      ) {
        continue;
      }
      current = appendPhysicalCriticalChecks(current, {
        unitId: host.id,
        sourceUnitId: squad.id,
        d6Roller,
        locations: [hit],
        criticalHitModifier: hardenedCriticalModifier(
          { location, armorDamage: damage },
          target.armorTypeByLocation,
        ),
        // The rear of a torso, unless the damage passed inward.
        ...(location.startsWith(hit) ? { struckLocation: location } : {}),
        phase: GamePhase.WeaponAttack,
      });
    }
  }
  return dislodgeFromDownedFlyers(session, current, d6Roller, flies);
}

/** MP the host spent on this turn's jump, from its movement record. */
function jumpMpUsed(session: ICombatLog, unitId: string): number {
  for (let index = session.events.length - 1; index >= 0; index -= 1) {
    const event = session.events[index];
    if (!event || event.turn !== session.currentState.turn) break;
    if (event.type !== GameEventType.MovementDeclared) continue;
    const payload = event.payload as IMovementDeclaredPayload;
    if (payload.unitId === unitId) return payload.mpUsed;
  }
  return 0;
}

/**
 * A swarmed 'Mech's piloting check against the infantry on it, on `grid`'s
 * terrain: two d6 and no reroll.
 */
export function appendSwarmedCheck<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  piloting: number,
  check: IPendingPSR,
  { d6Roller, grid }: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): {
  readonly log: Log;
  readonly passed: boolean;
  readonly targetNumber: number;
} {
  const targetNumber = pilotingTargetFor(
    unit,
    piloting,
    check,
    log.config.optionalRules,
    { grid },
  );
  const roll = d6Roller() + d6Roller();
  const passed = roll >= targetNumber;
  const { turn, phase } = log.currentState;
  return {
    log: appendEvent(
      log,
      createPSRResolvedEvent({
        gameId: log.id,
        sequence: log.events.length,
        turn,
        phase,
        unitId: unit.id,
        targetNumber,
        roll,
        modifiers: targetNumber - piloting,
        passed,
        reason: check.reason,
      }),
    ),
    passed,
    targetNumber,
  };
}

/**
 * Every swarmed 'Mech that jumped this turn tries to shake its squad off: its
 * piloting check with its hex's terrain modifier and +4, +5 against magnetic
 * claws (MovePathHandler.java:1704-1770).
 */
export function resolveJumpShakeOff<Log extends ICombatLog>(
  session: Log,
  input: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): Log {
  let current = session;
  for (const { squad, host } of swarmers(session)) {
    const unit = current.currentState.units[host.id];
    const { piloting } = skillsInBattle(current, host.id);
    const combat = squad.combatState;
    if (
      !unit ||
      piloting === undefined ||
      unit.movementThisTurn !== MovementType.Jump ||
      !getUnitOperability(unit).onField
    ) {
      continue;
    }
    const grid = effectiveSessionGrid(current, input.grid);
    const check: IPendingPSR = {
      entityId: unit.id,
      reason: 'Shake off swarming infantry',
      additionalModifier:
        combat?.kind === 'squad' && combat.state.hasMagneticClaws ? 5 : 4,
      triggerSource: squad.id,
    };
    const rolled = appendSwarmedCheck(current, unit, piloting, check, {
      d6Roller: input.d6Roller,
      grid,
    });
    current = rolled.log;
    if (!rolled.passed) continue;
    current = dislodgeByJump(current, squad.id, {
      jumpMpUsed: jumpMpUsed(current, unit.id),
      intoWater: grid ? fallWaterDepth(grid, unit.position) > 0 : false,
      d6Roller: input.d6Roller,
    });
  }
  return current;
}
