/**
 * The driver's order to shake a swarming squad or platoon off a vehicle, part
 * of a move at flank speed (MegaMek 48fcb2f64). The vehicle pays the flank
 * MP above its cruise MP and drives no farther than its cruise MP
 * (ShakeOffSwarmersStep.java:60-64); a vehicle with none cannot order it
 * (MoveStep.java:2847-2858). The driving roll is in MovePathHandler.java:
 * 1457-1540.
 */

import { getHeatMovementPenalty } from '@/constants/heat';
import {
  type Facing,
  type ICombatLog,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IPendingPSR,
  type IUnitGameState,
  MovementType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import type { D6Roller } from '../diceTypes';

import { createPSRResolvedEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionEvents';
import { getMaxMP } from '../movement/calculations';
import { fallWaterDepth } from '../movement/fallDrop';
import {
  terrainAt,
  terrainFeaturesFromTag,
  terrainPilotingModifier,
} from '../movement/terrainFeatureQueries';
import { effectiveSessionGrid } from '../sessionTerrain';
import { appendImplantReactions } from '../suicideImplants';
import { getUnitOperability } from '../unitOperability';
import { drivingTarget } from '../vehicleAirborneCrash';
import { swarmDamage } from './swarmDamage';
import { dislodgeByShakeOff, swarmerFlies } from './swarmDislodge';

/** The order's name on the movement bar and in hosted matches. */
export const SHAKE_OFF_SWARM_LABEL = 'Shake Off Swarm';
/** The reason its roll records, which names the roll in the log. */
export const SHAKE_OFF_SWARM_REASON = 'Shake off swarming infantry';
/** The same for a swarmed 'Mech that drops prone. */
export const DROP_ON_SWARM_REASON = 'Drop prone on swarming infantry';

function mpFor(
  unit: Pick<IUnitGameState, 'heat'>,
  capability: IMovementCapability,
  movementType: MovementType,
): number {
  return getMaxMP(capability, movementType, getHeatMovementPenalty(unit.heat));
}

/** The MP the order itself takes: flank less cruise. */
export function shakeOffSwarmMpCost(
  unit: Pick<IUnitGameState, 'heat'>,
  capability: IMovementCapability,
): number {
  return (
    mpFor(unit, capability, MovementType.Run) -
    mpFor(unit, capability, MovementType.Walk)
  );
}

/**
 * Why the unit cannot give the order now, or null when it can. `capability`
 * is the unit's MP as it stands in the battle.
 */
export function shakeOffSwarmBlockedReason(
  unit: IUnitGameState,
  capability: IMovementCapability | undefined,
): string | null {
  if (
    unit.combatState?.kind !== 'vehicle' ||
    unit.swarmedByUnitId === undefined
  ) {
    return 'Only a swarmed vehicle can shake infantry off';
  }
  // A stunned crew cannot flank (MoveStep.java:1111-1113).
  if (unit.combatState.state.motive.crewStunnedPhases > 0) {
    return 'A stunned crew cannot move at flank speed';
  }
  return capability && shakeOffSwarmMpCost(unit, capability) > 0
    ? null
    : 'The vehicle cannot move at flank speed';
}

/** Why this move cannot carry the order; `routeCost` is the drive alone. */
export function shakeOffSwarmMoveBlockedReason(
  unit: IUnitGameState,
  capability: IMovementCapability | undefined,
  movementType: MovementType,
  routeCost: number,
): string | null {
  const reason = shakeOffSwarmBlockedReason(unit, capability);
  if (reason || !capability) return reason;
  if (movementType !== MovementType.Run) {
    return 'Shaking infantry off takes a move at flank speed';
  }
  const cruise = mpFor(unit, capability, MovementType.Walk);
  return routeCost > cruise
    ? `Shaking infantry off leaves ${cruise} MP to drive`
    : null;
}

/** A move as a player's screen declares it. */
interface IDraftedMove {
  readonly destination: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly path: readonly IHexCoordinate[];
  readonly backward?: true;
  readonly backwardHexes?: readonly number[];
  readonly stayProne?: true;
}

/**
 * The move that carries the order from what a player has drafted: that drive
 * at flank speed, or with nothing drafted a move that stays in the hex.
 */
export function shakeOffSwarmMove(
  drafted: IDraftedMove | null,
  unit: Pick<IUnitGameState, 'position' | 'facing'>,
): IDraftedMove {
  const stays = {
    destination: unit.position,
    facing: unit.facing,
    path: [unit.position],
  };
  return { ...(drafted ?? stays), movementType: MovementType.Run };
}

interface IShakeOffInput {
  readonly unitId: string;
  readonly grid?: IHexGrid;
  /** The squad has jump or VTOL movement (SwarmShakeOffHandler.java:97-102). */
  readonly squadFlies?: boolean;
}

/**
 * The driving skill the roll needs: the hex's terrain and +4 (+2 for a VTOL),
 * one more against magnetic claws. Undefined when nothing is attached.
 */
export function shakeOffSwarmTargetNumber(
  session: ICombatLog,
  { unitId, grid }: IShakeOffInput,
): number | undefined {
  const unit = session.currentState.units[unitId];
  const vehicle =
    unit?.combatState?.kind === 'vehicle' ? unit.combatState.state : undefined;
  const squadId = unit?.swarmedByUnitId;
  if (!unit || !vehicle || squadId === undefined) return undefined;
  const squad = session.currentState.units[squadId]?.combatState;
  const board = effectiveSessionGrid(session, grid);
  // Terrain counts only for a vehicle on the ground (Entity.java:13623-13627).
  const airborne = (vehicle.altitude ?? 0) > 0;
  const piloting =
    unit.piloting ??
    session.units?.find(({ id }) => id === unitId)?.piloting ??
    5;
  return (
    drivingTarget({ unit: { ...unit, piloting }, vehicle }) +
    (board && !airborne
      ? terrainPilotingModifier(
          terrainFeaturesFromTag(terrainAt(board, unit.position)),
          unit.abilities,
        )
      : 0) +
    (vehicle.motionType === GroundMotionType.VTOL ? 2 : 4) +
    (squad?.kind === 'squad' && squad.state.hasMagneticClaws ? 1 : 0)
  );
}

/**
 * Whether the riders can still hurt the vehicle (a squad's hit also rolls for
 * a critical) and the roll can succeed on 2D6: the computer's reason to try.
 */
export function worthShakingOff(
  session: ICombatLog,
  input: IShakeOffInput,
): boolean {
  const { units } = session.currentState;
  const squad = units[units[input.unitId]?.swarmedByUnitId ?? ''];
  return (
    squad !== undefined &&
    getUnitOperability(squad).canAct &&
    (squad.combatState?.kind === 'squad' || swarmDamage(squad) > 0) &&
    (shakeOffSwarmTargetNumber(session, input) ?? Infinity) <= 12
  );
}

/**
 * Roll the order once the move is made. On a success the squad comes off: it
 * drowns in water; otherwise a platoon takes 3D6 and each trooper of a squad
 * 1 point, or the vehicle's height when it is in the air, where jumping and
 * flying infantry take none (SwarmShakeOffHandler.java:82-150).
 */
export function appendShakeOffSwarm<Log extends ICombatLog>(
  session: Log,
  input: IShakeOffInput & { readonly d6Roller: D6Roller },
): Log {
  const unit = session.currentState.units[input.unitId];
  const squadId = unit?.swarmedByUnitId;
  const targetNumber = shakeOffSwarmTargetNumber(session, input);
  if (
    !unit ||
    unit.combatState?.kind !== 'vehicle' ||
    squadId === undefined ||
    targetNumber === undefined ||
    !getUnitOperability(unit).onField
  ) {
    return session;
  }
  const roll = input.d6Roller() + input.d6Roller();
  const passed = roll >= targetNumber;
  const { turn, phase } = session.currentState;
  const reason: IPendingPSR['reason'] = SHAKE_OFF_SWARM_REASON;
  const rolled = appendEvent(
    session,
    createPSRResolvedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId: unit.id,
      targetNumber,
      roll,
      modifiers:
        targetNumber -
        (session.units?.find(({ id }) => id === unit.id)?.piloting ??
          unit.piloting ??
          5),
      passed,
      reason,
    }),
  );
  if (!passed) return rolled;
  const board = effectiveSessionGrid(session, input.grid);
  const altitude = unit.combatState.state.altitude ?? 0;
  const shaken = dislodgeByShakeOff(rolled, squadId, {
    trooperDamage: altitude > 0 ? altitude : 1,
    unharmed:
      altitude > 0 &&
      (input.squadFlies === true ||
        swarmerFlies(session.units?.find(({ id }) => id === squadId))),
    intoWater: board ? fallWaterDepth(board, unit.position) > 0 : false,
    d6Roller: input.d6Roller,
  });
  return appendImplantReactions(
    shaken,
    shaken.events.slice(rolled.events.length),
    input,
  );
}

/** What a player is told before giving the order. */
export interface IShakeOffSwarmOffer {
  readonly targetNumber: number;
  /** MP left to drive; absent when the unit's MP is not known. */
  readonly driveMp?: number;
}

/**
 * The order as a player may give it now, or null. `capability` is the unit's
 * MP as it stands; a screen without it offers the order and the battle decides.
 */
export function shakeOffSwarmOffer(
  session: IGameSession,
  unitId: string,
  capability: IMovementCapability | null | undefined,
): IShakeOffSwarmOffer | null {
  const unit = session.currentState.units[unitId];
  const targetNumber = shakeOffSwarmTargetNumber(session, { unitId });
  if (!unit || targetNumber === undefined) return null;
  const stunned =
    unit.combatState?.kind === 'vehicle' &&
    unit.combatState.state.motive.crewStunnedPhases > 0;
  if (!capability) return stunned ? null : { targetNumber };
  return shakeOffSwarmBlockedReason(unit, capability) === null
    ? { targetNumber, driveMp: mpFor(unit, capability, MovementType.Walk) }
    : null;
}
