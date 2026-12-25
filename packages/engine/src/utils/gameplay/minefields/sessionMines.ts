/**
 * Mines in an event-sourced battle: the player's, a hosted match, the computer
 * player and the simulator. Every outcome of `mineEntry` becomes events through
 * the shared damage, critical, destruction and piloting-check owners.
 */
import type {
  ICombatLog,
  IGameEvent,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IMovementDeclaredPayload,
  IPhysicalDisplacement,
} from '@/types/gameplay';

import { GamePhase, MovementType } from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { D6Roller } from '../diceTypes';

import {
  createEmpMinefieldEffectAppliedEvent,
  createMinefieldChangedEvent,
} from '../gameEvents/status';
import { createPSRTriggeredEvent } from '../gameEvents/statusChecks';
import { appendEvent } from '../gameSessionEvents';
import {
  appendPhysicalLocationDamage,
  resolvePhysicalLocationDamage,
} from '../gameSessionPhysicalLocationDamage';
import { checkAndQueueDamagePSRs } from '../gameSessionPSR';
import { coordToKey } from '../hexMath';
import { effectiveSessionGrid } from '../sessionTerrain';
import { appendMineImplantReaction } from '../suicideImplants';
import {
  enterMinedHex,
  enterMinedSteps,
  fallIntoMinedHex,
  type IMineHost,
} from './mineEntry';
import { revealRepresentedMinefield } from './mineState';
import {
  type IVehicleMineInput,
  mineBlow,
  mineInfernoSalvo,
  vehicleMineInferno,
  vehicleMineMotive,
} from './vehicleMineEvents';

interface ISessionMineOptions {
  readonly grid: IHexGrid;
  readonly d6Roller: D6Roller;
}

/** `IMineHost.rollNow` against the log. */
interface IRollNow<Log> {
  readonly rollNow?: (log: Log, unitId: string) => Log;
}

/** Run `run` against a battle's log; `phase` is stamped on what it records. */
export function appendMineEffects<Log extends ICombatLog>(
  log: Log,
  { grid, d6Roller, rollNow }: ISessionMineOptions & IRollNow<Log>,
  phase: GamePhase,
  run: (host: IMineHost) => void,
): Log {
  let current: ICombatLog = log;
  const sessionUnit = (unitId: string) =>
    current.units?.find((unit) => unit.id === unitId);
  const append = (
    create: (gameId: string, sequence: number, turn: number) => IGameEvent,
  ): void => {
    current = appendEvent(
      current,
      create(current.id, current.events.length, current.currentState.turn),
    );
  };

  const vehicleInput = (unitId: string): IVehicleMineInput => ({
    gameId: current.id,
    turn: current.currentState.turn,
    phase,
    history: current.events,
    roster: current.units,
    unit: entryAt(current.currentState.units, unitId),
    d6Roller,
    grid,
  });

  run({
    state: () => current.currentState,
    grid,
    d6Roller,
    tonnageOf: (unitId) =>
      current.currentState.units[unitId]?.tonnage ??
      sessionUnit(unitId)?.tonnage,
    strikeMech: (unitId, location, damage) => {
      const damageResult = resolvePhysicalLocationDamage(
        current,
        entryAt(current.currentState.units, unitId),
        location,
        damage,
        d6Roller,
        // A mine is not an impact (TWGameManager sets no damage type for it).
        null,
      );
      current = appendPhysicalLocationDamage({
        session: current,
        turn: current.currentState.turn,
        unitId,
        sourceUnitId: unitId,
        d6Roller,
        damageResult,
        phase,
      });
      return damageResult.result.locationDamages;
    },
    settleMech: () => {
      current = checkAndQueueDamagePSRs(current);
    },
    strikeUnit: (unitId, damage, hex) => {
      const blow = mineBlow(vehicleInput(unitId), damage, hex);
      current = appendMineImplantReaction(
        blow.reduce(appendEvent, current),
        blow,
        { d6Roller, grid },
        hex ?? entryAt(current.currentState.units, unitId).position,
      );
    },
    infernoVehicle: (unitId) => {
      current = vehicleMineInferno(vehicleInput(unitId)).reduce(
        appendEvent,
        current,
      );
    },
    infernoSalvo: (unitId, missiles) => {
      current = mineInfernoSalvo(vehicleInput(unitId), missiles).reduce(
        appendEvent,
        current,
      );
    },
    shakeVehicleMotive: (unitId) => {
      current = vehicleMineMotive(vehicleInput(unitId)).reduce(
        appendEvent,
        current,
      );
    },
    queuePsr: (unitId, psr) =>
      append((gameId, sequence, turn) =>
        createPSRTriggeredEvent({
          gameId,
          sequence,
          turn,
          phase,
          unitId,
          reason: psr.reason,
          additionalModifier: psr.additionalModifier,
          triggerSource: psr.triggerSource,
          basePilotingSkill:
            sessionUnit(unitId)?.piloting ??
            current.currentState.units[unitId]?.piloting,
          reasonCode: psr.reasonCode,
        }),
      ),
    ...(rollNow
      ? {
          rollNow: (unitId: string) => {
            current = rollNow(current as Log, unitId);
          },
        }
      : {}),
    emp: (effect) =>
      append((gameId, sequence, turn) =>
        createEmpMinefieldEffectAppliedEvent(
          gameId,
          sequence,
          turn,
          phase,
          effect,
        ),
      ),
    infernoHeat: (unitId, externalHeat, hex) => {
      const minefield = current.currentState.minefields?.[coordToKey(hex)];
      if (!minefield) return;
      append((gameId, sequence, turn) =>
        createMinefieldChangedEvent(gameId, sequence, turn, phase, {
          operation: 'reveal',
          hex,
          minefield: revealRepresentedMinefield(minefield),
          reason: 'movement_detonation',
          sourceUnitId: unitId,
          externalHeat,
        }),
      );
    },
    changeMinefield: (payload) =>
      append((gameId, sequence, turn) =>
        createMinefieldChangedEvent(gameId, sequence, turn, phase, payload),
      ),
  });

  return current as Log;
}

interface IGroundEntry {
  readonly kind: 'forward';
  readonly from: IHexCoordinate | undefined;
  readonly to: IHexCoordinate;
}

/** The hexes of a ground route after the first, each entered from the last. */
export function groundEntries(
  path: readonly IHexCoordinate[],
): readonly IGroundEntry[] {
  return path.slice(1).map((to, index) => ({
    kind: 'forward',
    from: path[index],
    to,
  }));
}

/**
 * The mines along the route a unit has just declared. The declaration keeps the
 * path, so each hex after the first is entered on the ground; a jump enters
 * only the hex it lands in.
 */
export function appendMovementMines(
  session: IGameSession,
  options: ISessionMineOptions & {
    readonly declared: IMovementDeclaredPayload;
  },
): IGameSession {
  const { unitId, from, to, movementType, path = [] } = options.declared;
  const steps =
    movementType === MovementType.Jump
      ? [{ kind: 'jump', from, to }]
      : groundEntries(path);
  return appendMineEffects(session, options, GamePhase.Movement, (host) =>
    enterMinedSteps(host, unitId, steps),
  );
}

/**
 * The mine under a unit that has just fallen. `grid` omitted: the board the
 * battle recorded.
 */
export function appendFallMines<Log extends ICombatLog>(
  log: Log,
  options: {
    readonly unitId: string;
    readonly grid: IHexGrid | undefined;
    readonly d6Roller: D6Roller;
  },
): Log {
  const grid = effectiveSessionGrid(log, options.grid) ?? {
    config: { radius: 0 },
    hexes: new Map(),
  };
  return appendMineEffects(
    log,
    { grid, d6Roller: options.d6Roller },
    log.currentState.phase,
    (host) => fallIntoMinedHex(host, options.unitId),
  );
}

/** The mines under units that a physical attack pushed, threw or dropped. */
export function appendDisplacementMines(
  session: IGameSession,
  options: {
    readonly grid: IHexGrid | undefined;
    readonly d6Roller: D6Roller;
    readonly displacements: readonly IPhysicalDisplacement[];
    /** The phase the units were pushed in; the physical phase when left out. */
    readonly phase?: GamePhase;
  },
): IGameSession {
  const { grid, d6Roller, displacements } = options;
  if (!grid) return session;
  return appendMineEffects(
    session,
    { grid, d6Roller },
    options.phase ?? GamePhase.PhysicalAttack,
    (host) => {
      for (const { unitId, from, to } of displacements) {
        if (coordToKey(from) === coordToKey(to)) continue;
        if (host.state().units[unitId]?.destroyed) continue;
        enterMinedHex(host, unitId, to);
      }
    },
  );
}
