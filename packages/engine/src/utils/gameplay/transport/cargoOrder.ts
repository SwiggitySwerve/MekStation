/**
 * Infantry gets on and off a ground vehicle as part of the vehicle's move
 * (MegaMek 48fcb2f64). Each unit that gets on takes 1 MP, one that gets off
 * none (MoveStep.java:2743-2830), and one move does either, never both
 * (MovePath.java:538). Player, hosted match and screen all ask this file.
 */
import type {
  Facing,
  IGameConfig,
  IGameSession,
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICargoOrder } from '@/types/gameplay/CargoOrder';
import type {
  IUnitBoardedPayload,
  IUnitGotOffPayload,
} from '@/types/gameplay/GameSessionStatusEvents';

import { getHeatMovementPenalty } from '@/constants/heat';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { swarmHostId } from '../battlearmor/swarm';
import { createEventBase } from '../gameEvents/base';
import { appendEvent } from '../gameSessionEvents';
import { applyUnitBoarded, applyUnitGotOff } from '../gameState/passengerState';
import { hexDistance } from '../hexMath';
import {
  getMaxMP,
  getMovementStepCostBreakdown,
  movementCostContextForCapability,
} from '../movement/calculations';
import { pilotMovementFacts } from '../movement/costContext';
import { movementModeForPath } from '../movement/mode';
import { gridForForcedMovement } from '../movement/occupancy';
import { resolveRuntimeMovementCapability } from '../movement/runtimeCapability';
import { isLargeSupportTank, unitSightLevel } from '../movement/stacking';
import { getUnitOperability } from '../unitOperability';
import { passengersOf } from './passengers';
import { freeRoomFor } from './troopRoom';

/** Campaigns do not know of passengers yet, so their battles have none. */
const CAMPAIGN_REASON =
  'Infantry cannot ride in vehicles in campaign battles yet';

const NOT_ON_BOARD = 'That unit is not on the board';

/** What the rules of an order read beside the state. */
export interface ICargoField {
  readonly grid: IHexGrid;
  readonly movementByUnit: Pick<
    ReadonlyMap<string, IMovementCapability>,
    'get'
  >;
  readonly config: Pick<IGameConfig, 'campaignId' | 'contractId'>;
}

/** Why no unit gets on or off this carrier now, whoever it is. */
function carrierRefusal(
  carrier: IUnitGameState,
  { config }: Pick<ICargoField, 'config'>,
): string | undefined {
  const { combatState } = carrier;
  if (
    combatState?.kind !== 'vehicle' ||
    !carrier.troopRooms?.length ||
    combatState.state.motionType === GroundMotionType.VTOL ||
    combatState.state.motionType === GroundMotionType.WIGE
  )
    return 'This unit carries no infantry';
  if (config.campaignId != null || config.contractId != null)
    return CAMPAIGN_REASON;
  if (!getUnitOperability(carrier).canAct) return 'The vehicle cannot act';
  return combatState.state.motive.crewStunnedPhases > 0
    ? 'The crew is stunned'
    : undefined;
}

/**
 * Why `unit` cannot get on `carrier` where both stand. It may not have moved
 * or got off this turn (Entity.java:2398-2404, which also bars one that clears
 * mines; no unit does that here); a large support vehicle takes
 * units from the hexes around it (Compute.java:8279-8306).
 */
function getOnRefusal(
  state: IGameState,
  carrier: IUnitGameState,
  unit: IUnitGameState,
): string | undefined {
  // As for an unknown unit: the answer must not tell that a hidden one exists.
  if (unit.side !== carrier.side) return NOT_ON_BOARD;
  if (!getUnitOperability(unit).onField) return 'That unit is out of battle';
  const reach = isLargeSupportTank(carrier) ? 1 : 0;
  if (
    hexDistance(unit.position, carrier.position) !== reach ||
    (unitSightLevel(unit)?.heldLevel ?? 0) !==
      (unitSightLevel(carrier)?.heldLevel ?? 0)
  )
    return 'That unit is not where the vehicle is';
  if (unit.hexesMovedThisTurn > 0) return 'That unit has moved this turn';
  if (unit.cameOffHost) return 'That unit got off this turn';
  if (swarmHostId(unit) !== undefined) return 'That unit swarms an enemy';
  if (unit.layingCharges) return 'That unit is laying demolition charges';
  return freeRoomFor(state, carrier, unit)
    ? undefined
    : 'There is no room for that unit';
}

/**
 * Why `unitId` cannot get off into its carrier's hex: too many units there, or
 * ground it cannot stand on (MoveStep.java:2788-2793).
 */
export function getOffRefusal(
  state: IGameState,
  carrier: IUnitGameState,
  unitId: string,
  { grid, movementByUnit }: ICargoField,
): string | undefined {
  const passenger = state.passengers?.[unitId];
  if (passenger?.carrierId !== carrier.id) return 'That unit is not aboard';
  const { position } = carrier;
  const unit = { ...passenger.unit, position };
  const capability = movementByUnit.get(unitId);
  if (
    capability &&
    getMovementStepCostBreakdown(
      grid,
      position,
      movementModeForPath(MovementType.Walk, capability),
      undefined,
      {
        ...movementCostContextForCapability(MovementType.Walk, capability),
        ...pilotMovementFacts(unit),
      },
    ).blockedReason !== undefined
  )
    return 'That unit cannot stand in this hex';
  const full = gridForForcedMovement(grid, {
    ...state.units,
    [unitId]: unit,
  }).stackingViolator(unitId, position, new Set());
  return full === undefined ? undefined : 'This hex is full';
}

/** One unit getting on or off, as its event records it. */
type CargoStep =
  | {
      readonly type: GameEventType.UnitBoarded;
      readonly payload: IUnitBoardedPayload;
    }
  | {
      readonly type: GameEventType.UnitGotOff;
      readonly payload: IUnitGotOffPayload;
    };

/** What the order does with its carrier where `state` has it, or why not. */
function cargoSteps(
  state: IGameState,
  carrierId: string,
  { kind, unitIds }: ICargoOrder,
  field: ICargoField,
): readonly CargoStep[] | string {
  const steps: CargoStep[] = [];
  let now = state;
  for (const unitId of unitIds) {
    const carrier = now.units[carrierId];
    if (!carrier) return 'This unit carries no infantry';
    const refusal = carrierRefusal(carrier, field);
    if (refusal) return refusal;
    if (kind === 'load') {
      const unit = now.units[unitId];
      const refused = unit ? getOnRefusal(now, carrier, unit) : NOT_ON_BOARD;
      const place = unit && freeRoomFor(now, carrier, unit);
      if (refused || !place) return refused ?? 'There is no room for that unit';
      const payload = { unitId, carrierId, ...place, turn: now.turn };
      steps.push({ type: GameEventType.UnitBoarded, payload });
      now = applyUnitBoarded(now, payload);
    } else {
      const refused = getOffRefusal(now, carrier, unitId, field);
      if (refused) return refused;
      const { position, facing } = carrier;
      const payload = { unitId, carrierId, position, facing, turn: now.turn };
      steps.push({ type: GameEventType.UnitGotOff, payload });
      now = applyUnitGotOff(now, payload);
    }
  }
  return steps;
}

/** The MP the order adds to the move. */
export function cargoMpCost(order: ICargoOrder | undefined): number {
  return order?.kind === 'load' ? order.unitIds.length : 0;
}

/** The end of a move with an order. */
interface ICargoMove extends Pick<ICargoField, 'grid' | 'movementByUnit'> {
  readonly session: IGameSession;
  readonly unitId: string;
  readonly to: IHexCoordinate;
}

const fieldOf = ({ session, grid, movementByUnit }: ICargoMove) => ({
  grid,
  movementByUnit,
  config: session.config,
});

function mpOf(
  { unitId, movementByUnit }: ICargoMove,
  unit: IUnitGameState,
  movementType: MovementType,
): number {
  const capability = resolveRuntimeMovementCapability(
    unit,
    movementByUnit.get(unitId),
  );
  return capability
    ? getMaxMP(capability, movementType, getHeatMovementPenalty(unit.heat))
    : 0;
}

/** A vehicle that gives the order where it stands needs no working drive. */
export const standsForCargo = (
  move: Pick<ICargoMove, 'to'> & {
    readonly facing: Facing;
    readonly cargo?: ICargoOrder;
  },
  unit: Pick<IUnitGameState, 'position' | 'facing'>,
): boolean =>
  move.cargo !== undefined &&
  hexDistance(move.to, unit.position) === 0 &&
  move.facing === unit.facing;

/**
 * The speed a move with an order counts as. One that starts with it, so stays
 * where it is, is a walk while the MP reach (MoveStep.java:2745-2752); after a
 * drive the speed stays that of the drive.
 */
export function cargoMovementType(
  move: ICargoMove & {
    readonly facing: Facing;
    readonly movementType: MovementType;
    readonly cargo?: ICargoOrder;
  },
  unit: IUnitGameState,
): MovementType {
  if (!standsForCargo(move, unit)) return move.movementType;
  return cargoMpCost(move.cargo) > mpOf(move, unit, MovementType.Walk)
    ? MovementType.Run
    : MovementType.Walk;
}

/** Why a move that takes `driveMp` for the drive cannot carry the order. */
export function cargoMoveRefusal(
  move: ICargoMove,
  order: ICargoOrder,
  driveMp: number,
): string | undefined {
  const { currentState } = move.session;
  const unit = currentState.units[move.unitId];
  if (!unit || order.unitIds.length === 0) return 'Nobody to carry was named';
  const cost = cargoMpCost(order);
  if (cost > 0 && driveMp + cost > mpOf(move, unit, MovementType.Run))
    return `Loading takes ${cost} MP more than the drive leaves`;
  return cargoOrderRefusal(
    currentState,
    move.unitId,
    move.to,
    order,
    fieldOf(move),
  );
}

/** Why the carrier could not give the order once it stands at `to`. */
function cargoOrderRefusal(
  state: IGameState,
  carrierId: string,
  to: IHexCoordinate,
  order: ICargoOrder,
  field: ICargoField,
): string | undefined {
  const carrier = state.units[carrierId];
  if (!carrier) return 'This unit carries no infantry';
  const there = {
    ...state,
    units: { ...state.units, [carrierId]: { ...carrier, position: to } },
  };
  const steps = cargoSteps(there, carrierId, order, field);
  return typeof steps === 'string' ? steps : undefined;
}

/**
 * Carries the order out after the move. A carrier that never reached its hex,
 * or was lost on the way, carries out nothing.
 */
export function appendCargoOrder(
  session: IGameSession,
  move: ICargoMove,
  order: ICargoOrder,
): IGameSession {
  const { unitId: carrierId, to } = move;
  const carrier = session.currentState.units[carrierId];
  if (!carrier || hexDistance(carrier.position, to) > 0) return session;
  const steps = cargoSteps(
    session.currentState,
    carrierId,
    order,
    fieldOf(move),
  );
  if (typeof steps === 'string') return session;
  return steps.reduce(
    (log, { type, payload }) =>
      appendEvent(log, {
        ...createEventBase(
          log.id,
          log.events.length,
          type,
          payload.turn,
          GamePhase.Movement,
          carrierId,
        ),
        payload,
      }),
    session,
  );
}

/** An order the screen shows: as a button, or with the reason it cannot be. */
export interface ICargoOffer {
  readonly order: ICargoOrder;
  readonly refusal?: string;
}

/**
 * The orders to think of after a move that takes `driveMp`: each unit aboard
 * getting off, each of its side's infantry where the move ends getting on, and
 * everyone at once where that is possible. A unit that a teammate commands is
 * not asked to get on.
 */
export function cargoOffers(
  move: ICargoMove,
  driveMp: number,
  commandedBy?: (unitId: string) => string | undefined,
): readonly ICargoOffer[] {
  const { currentState } = move.session;
  const carrier = currentState.units[move.unitId];
  if (!carrier) return [];
  const reach = isLargeSupportTank(carrier) ? 1 : 0;
  const near = Object.values(currentState.units).filter(
    (unit) =>
      unit.side === carrier.side &&
      unit.transportMass !== undefined &&
      !commandedBy?.(unit.id) &&
      getUnitOperability(unit).onField &&
      hexDistance(unit.position, move.to) === reach,
  );
  const aboard = passengersOf(currentState, carrier.id);
  const offer = (
    kind: ICargoOrder['kind'],
    unitIds: readonly string[],
  ): ICargoOffer => {
    const order = { kind, unitIds };
    return { order, refusal: cargoMoveRefusal(move, order, driveMp) };
  };
  return [
    ['unload', aboard.map(({ unit }) => unit.id)] as const,
    ['load', near.map(({ id }) => id)] as const,
  ].flatMap(([kind, unitIds]) => {
    const each = unitIds.map((id) => offer(kind, [id]));
    const able = each.flatMap(({ order, refusal }) =>
      refusal ? [] : order.unitIds,
    );
    const all = able.length > 1 ? offer(kind, able) : undefined;
    return all && !all.refusal ? [...each, all] : each;
  });
}
