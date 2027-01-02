/**
 * Tunnels for infantry, MekStation's own rule; MegaMek has none. A platoon or
 * squad goes in at one entrance at the start of its movement, spends its whole
 * turn on it, names the entrance it comes up at, and is off the board until the
 * End phase it is due in. Nothing here rolls a die.
 *
 * Player, screen and computer player all ask this file.
 */
import type { ITunnel } from '@/types/battlefield/Tunnel';
import type {
  IGameCreatedPayload,
  IGameSession,
  IGameState,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IUnitGameState,
} from '@/types/gameplay';
import type {
  ITunnelExitChosenPayload,
  IUnitCameUpPayload,
  IUnitWentBelowPayload,
} from '@/types/gameplay/GameSessionStatusEvents';

import {
  GameEventType,
  GamePhase,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';

import { swarmHostId } from './battlearmor/swarm';
import { isInside, standingBuildingOf } from './buildingShelter';
import { createEventBase } from './gameEvents/base';
import { GameplayActionRefused } from './gameSessionActivation';
import { lockMovement } from './gameSessionCore';
import { appendEvent } from './gameSessionEvents';
import { isBurning } from './hexFire';
import { coordToKey, hexDistance, hexEquals, hexRing } from './hexMath';
import { calculatePathMovementCost } from './movement/calculations';
import { movementCostContextForCapability } from './movement/costContext';
import { movementModeForPath } from './movement/mode';
import { findPath } from './movement/pathfinding';
import { standRefusal, type IStandField } from './movement/standRoom';
import { effectiveSessionGrid, terrainFeaturesAt } from './sessionTerrain';
import { getUnitOperability } from './unitOperability';

/** Hexes a unit gets along under the ground in a turn. */
const HEXES_A_TURN = 8;
const FEWEST_TURNS = 2;

/** The turns a way of `distance` hexes takes, the turn of going in included. */
export const turnsUnderground = (distance: number): number =>
  Math.max(FEWEST_TURNS, Math.ceil(distance / HEXES_A_TURN));

const NO_TUNNELS: readonly ITunnel[] = [];

/** The tunnels of a battle, from its opening; none when it has no such rule. */
export const tunnelsOf = ({
  events,
}: Pick<IGameSession, 'events'>): readonly ITunnel[] =>
  (events[0]?.payload as IGameCreatedPayload | undefined)?.tunnels ??
  NO_TUNNELS;

/** The tunnel with an entrance in this hex, and which of them it is. */
export function entranceAt(
  tunnels: readonly ITunnel[],
  hex: IHexCoordinate,
): { readonly tunnel: ITunnel; readonly number: number } | undefined {
  for (const tunnel of tunnels) {
    const index = tunnel.entrances.findIndex((each) => hexEquals(each, hex));
    if (index >= 0) return { tunnel, number: index + 1 };
  }
  return undefined;
}

const buildingAt = (grid: IHexGrid | undefined, hex: IHexCoordinate) =>
  standingBuildingOf(grid?.hexes.get(coordToKey(hex))?.terrain);

/**
 * Whether a unit fits into a hatch: battle armor, and foot, jump and motorized
 * platoons without field guns or riding animals.
 */
export function fitsHatch({
  battleArmorInit,
  infantryInit,
}: Pick<IGameUnit, 'battleArmorInit' | 'infantryInit'>): boolean {
  if (battleArmorInit) return true;
  return (
    infantryInit !== undefined &&
    [
      SquadMotionType.FOOT,
      SquadMotionType.JUMP,
      SquadMotionType.MOTORIZED,
    ].includes(infantryInit.motionType) &&
    infantryInit.fieldGuns.length === 0 &&
    !infantryInit.beastMount
  );
}

/**
 * The last turn with an End phase, or none without a limit. A battle of six
 * phases is over as soon as its last turn begins (`hasReachedTurnLimit`).
 */
function lastEndPhase({ config, currentState }: IGameSession): number {
  if (!(config.turnLimit > 0)) return Infinity;
  return currentState.sequencedTurns ? config.turnLimit : config.turnLimit - 1;
}

/** Another entrance a unit may come up at. */
export interface ITunnelExit {
  readonly hex: IHexCoordinate;
  /** Which entrance of the tunnel it is, from 1. */
  readonly number: number;
  /** The turn at whose end the unit comes up. */
  readonly due: number;
  /** The turns it takes, this one included. */
  readonly turns: number;
  /** Why the unit cannot go there. */
  readonly refusal?: string;
}

/** What a unit in an entrance may do there. */
export interface ITunnelOffer {
  readonly tunnel: ITunnel;
  /** Which entrance of the tunnel the unit stands in, from 1. */
  readonly number: number;
  readonly exits: readonly ITunnelExit[];
  /** Why the unit cannot go in at all. */
  readonly refusal?: string;
}

/** Why this unit cannot start on any tunnel now, whichever way it leads. */
function unitRefusal(
  session: IGameSession,
  unit: IUnitGameState,
): string | undefined {
  const { phase, units } = session.currentState;
  const entry = session.units.find(({ id }) => id === unit.id);
  if (!entry || !fitsHatch(entry))
    return 'Only foot, jump and motorized platoons and battle armor fit in';
  if (phase !== GamePhase.Movement) return 'It can go in when it moves';
  if (unit.cameOffHost) return 'It got off a carrier this turn';
  if (unit.lockState !== LockState.Pending || unit.hexesMovedThisTurn > 0)
    return 'It has moved this turn';
  if (!getUnitOperability(unit).canAct) return 'It cannot act';
  if (swarmHostId(unit) !== undefined) return 'It swarms an enemy';
  if (unit.layingCharges) return 'It is laying demolition charges';
  return Object.values(units).some(
    (other) =>
      other.id !== unit.id &&
      other.side === unit.side &&
      getUnitOperability(other).canAct,
  )
    ? undefined
    : 'No other unit of its side can fight';
}

/**
 * What the tunnel under a unit offers it, or nothing where there is none. An
 * entrance that fell is still named, with the reason.
 */
export function tunnelOffer(
  session: IGameSession,
  board: IHexGrid,
  unitId: string,
): ITunnelOffer | undefined {
  const unit = session.currentState.units[unitId];
  const at = unit && entranceAt(tunnelsOf(session), unit.position);
  if (!at) return undefined;
  const { tunnel, number } = at;
  const grid = effectiveSessionGrid(session, board);
  const { turn } = session.currentState;
  const last = lastEndPhase(session);
  const exits = tunnel.entrances.flatMap((hex, index): ITunnelExit[] => {
    if (index + 1 === number) return [];
    const turns = turnsUnderground(hexDistance(unit.position, hex));
    const due = turn + turns - 1;
    const refusal = !buildingAt(grid, hex)
      ? 'This entrance has collapsed'
      : due > last
        ? 'It would come up after the last turn'
        : undefined;
    return [
      { hex, number: index + 1, due, turns, ...(refusal && { refusal }) },
    ];
  });
  const here = buildingAt(grid, unit.position);
  const standing = exits.filter(({ hex }) => buildingAt(grid, hex));
  const refusal =
    unitRefusal(session, unit) ??
    (!here
      ? 'The entrance has collapsed'
      : !isInside(unit, here.level)
        ? 'It is not inside the entrance'
        : standing.length === 0
          ? 'No other entrance of this tunnel stands'
          : standing.every((exit) => exit.refusal)
            ? 'It would come up after the last turn'
            : undefined);
  return { tunnel, number, exits, ...(refusal && { refusal }) };
}

/**
 * The turns a unit needs over the ground to `to`, for comparison with the way
 * below: the cheapest way of the path search, cut into turns at its walking
 * speed, or its jumps where those are faster. It pays for no turning and meets
 * nobody. Undefined where no way leads there.
 */
export function turnsAboveGround(
  grid: IHexGrid,
  from: IHexCoordinate,
  to: IHexCoordinate,
  capability: IMovementCapability,
): number | undefined {
  const { walkMP, jumpMP } = capability;
  const jumps =
    jumpMP > 0 ? Math.ceil(hexDistance(from, to) / jumpMP) : Infinity;
  const mode = movementModeForPath(MovementType.Walk, capability);
  const context = movementCostContextForCapability(
    MovementType.Walk,
    capability,
  );
  // A platoon without MP still gets one hex along in a turn.
  const perTurn = Math.max(walkMP, context.firstHexMaxMP === undefined ? 0 : 1);
  const path =
    perTurn > 0
      ? findPath({ grid, start: from, end: to, movementType: mode, context })
      : null;
  let turns = path ? 1 : Infinity;
  let left = perTurn;
  path?.slice(1).forEach((hex, index) => {
    const price = calculatePathMovementCost(
      grid,
      [path[index]!, hex],
      mode,
      context,
      { startsMove: left === perTurn },
    );
    if (price > left) {
      turns++;
      left = perTurn;
    }
    left = Math.max(0, left - price);
  });
  const fewest = Math.min(turns, jumps);
  return Number.isFinite(fewest) ? fewest : undefined;
}

const appended = (
  session: IGameSession,
  payload:
    | IUnitWentBelowPayload
    | ITunnelExitChosenPayload
    | IUnitCameUpPayload,
  type: GameEventType,
): IGameSession =>
  appendEvent(session, {
    ...createEventBase(
      session.id,
      session.events.length,
      type,
      session.currentState.turn,
      session.currentState.phase,
      payload.unitId,
    ),
    payload,
  });

/**
 * The unit spends its movement on going in. Throws when the rules refuse it.
 * Two events in one order: what the others may see, and the exit, which they
 * are not told.
 */
export function enterTunnel(
  session: IGameSession,
  board: IHexGrid,
  unitId: string,
  exit: IHexCoordinate,
): IGameSession {
  const offer = tunnelOffer(session, board, unitId);
  const chosen = offer?.exits.find(({ hex }) => hexEquals(hex, exit));
  const refusal = offer?.refusal ?? chosen?.refusal;
  if (!offer || !chosen || refusal)
    throw new GameplayActionRefused(refusal ?? 'No tunnel leads there');
  const { q, r } = session.currentState.units[unitId]!.position;
  const below = appended(
    lockMovement(session, unitId),
    { unitId, tunnelId: offer.tunnel.id, entrance: { q, r } },
    GameEventType.UnitWentBelow,
  );
  return appended(
    below,
    {
      unitId,
      exit: { q: chosen.hex.q, r: chosen.hex.r },
      due: chosen.due,
    },
    GameEventType.TunnelExitChosen,
  );
}

/**
 * Where a unit comes up that is `late` turns over its time. On time it needs a
 * standing exit with room. One turn later it digs itself out, and it takes the
 * nearest hex with room when the exit has none: each turn one ring farther out,
 * always in the same order round the exit. Such a hex must not burn and lies at
 * most one level above or below the exit; the exit itself may burn. Enemies in
 * the hex do not matter, only the number of units.
 */
function surfaceAt(
  state: IGameState,
  unit: IUnitGameState,
  exit: IHexCoordinate,
  late: number,
  field: IStandField,
): IHexCoordinate | undefined {
  const free = (position: IHexCoordinate) =>
    standRefusal(state.units, { ...unit, position }, field) === undefined;
  const levelOf = (hex: IHexCoordinate) =>
    field.grid.hexes.get(coordToKey(hex))?.elevation ?? 0;
  const fit = (hex: IHexCoordinate) =>
    Math.abs(levelOf(hex) - levelOf(exit)) <= 1 &&
    !isBurning(terrainFeaturesAt(field.grid, hex)) &&
    free(hex);
  if (late === 0)
    return buildingAt(field.grid, exit) && free(exit) ? exit : undefined;
  if (free(exit)) return exit;
  for (let ring = 1; ring <= late; ring++) {
    const hex = hexRing(exit, ring).find(fit);
    if (hex) return hex;
  }
  return undefined;
}

/**
 * The End phase, after fires and collapses: those whose time is up come back,
 * the one that went in first before the others, then as the battle lists them.
 * They set off no mines.
 */
export function bringUpFromTunnels(
  session: IGameSession,
  field: Omit<IStandField, 'grid'> & { readonly board: IHexGrid | undefined },
): IGameSession {
  const { below, turn } = session.currentState;
  if (!below) return session;
  const grid = effectiveSessionGrid(session, field.board);
  if (!grid) return session;
  const due = session.units
    .flatMap(({ id }) => {
      const { unit, since, comesUp } = below[id] ?? {};
      return unit && comesUp && comesUp.due <= turn
        ? [{ unit, since: since ?? turn, ...comesUp }]
        : [];
    })
    .toSorted((a, b) => a.since - b.since);
  return due.reduce((next, { unit, exit, due: round }) => {
    const hex = surfaceAt(next.currentState, unit, exit, turn - round, {
      ...field,
      grid,
    });
    if (!hex) return next;
    return appended(
      next,
      {
        unitId: unit.id,
        position: { q: hex.q, r: hex.r },
        facing: unit.facing,
        turn,
      },
      GameEventType.UnitCameUp,
    );
  }, session);
}
