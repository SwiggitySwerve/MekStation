/**
 * Resolve one family-specific hit into the same ordered events for a
 * session and a standalone simulation. Only the caller owns the live state.
 * The runner's private state cannot be used as an event-sourced session.
 */
import type {
  IGameEvent,
  IGameUnit,
  IGameState,
  IHexCoordinate,
  IUnitGameState,
  IUnitDestroyedPayload,
  IWeaponAttackData,
  VehicleAttackDirection,
} from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';

import type { D6Roller, DiceRoller } from './diceTypes';

import {
  type IGroundedDropshipHitResult,
  rollGroundedDropshipHit,
} from './aerospace/groundedDropshipHit';
import { groundedDropshipTarget } from './aerospace/groundedDropshipTarget';
import {
  emitAerospaceAttackHit,
  emitAerospaceDamage,
} from './gameSessionAerospaceAttackResolution';
import { buildUnitDestroyedEventOnce } from './gameSessionAttackResolutionHelpers';
import { emitProtoMechAttackHit } from './gameSessionProtoMechAttackResolution';
import { emitVehicleAttackHit } from './gameSessionVehicleAttackResolution';

export interface INativeAttackHit {
  readonly attackerId: string;
  readonly targetId: string;
  readonly targetState: IUnitGameState;
  readonly roster?: readonly IGameUnit[];
  readonly weaponId: string;
  readonly weaponData: IWeaponAttackData;
  readonly attackRollTotal: number;
  readonly toHitNumber: number;
  readonly attackDirection: VehicleAttackDirection;
  readonly ammoBinId?: string | null;
  readonly diceRoller: DiceRoller;
  readonly d6Roller: D6Roller;
}

export interface INativeHitEventWriter {
  readonly gameId: string;
  readonly turn: number;
  readonly nextSequence: number;
  readonly emit: (event: IGameEvent) => void;
}

interface INativeDamageBatch {
  readonly gameId: string;
  readonly turn: number;
  readonly phase: GamePhase;
  readonly history: readonly IGameEvent[];
  readonly targetId: string;
  readonly attackerId: string;
}

/** The session and runner preserve ordering and retain one destruction per victim. */
export function buildNativeDamageBatch(
  input: INativeDamageBatch,
  write: (
    output: INativeHitEventWriter,
  ) => IUnitDestroyedPayload['cause'] | undefined,
): readonly IGameEvent[] {
  const { gameId, turn, history } = input;
  const events: IGameEvent[] = [];
  const output: INativeHitEventWriter = {
    gameId,
    turn,
    get nextSequence() {
      return history.length + events.length;
    },
    emit(event) {
      events.push(event);
    },
  };
  const cause = write(output);
  if (cause) {
    const destroyed = buildUnitDestroyedEventOnce(history, {
      gameId,
      sequence: output.nextSequence,
      turn,
      phase: input.phase,
      unitId: input.targetId,
      cause,
      options: { killerUnitId: input.attackerId },
    });
    if (destroyed) output.emit(destroyed);
  }
  return events;
}

/** Covered legs already emitted the original miss and spent the attack.
 * Only the ship's native damage and possible destruction follow it. */
export function resolveGroundedDropshipCoverHit(input: {
  readonly currentState: IGameState;
  readonly history: readonly IGameEvent[];
  readonly gameId: string;
  readonly attackerId: string;
  readonly targetId: string;
  readonly damage: number;
  readonly d6Roller: D6Roller;
}): readonly IGameEvent[] {
  const { currentState, attackerId, targetId, damage, d6Roller } = input;
  const ship = currentState.units[targetId];
  const shooter = currentState.units[attackerId];
  const target = groundedDropshipTarget(ship);
  if (!target || !shooter || attackerId === targetId || damage <= 0) return [];
  const hit = rollGroundedDropshipHit({
    ...target,
    attackerPosition: shooter.position,
    d6Roller,
  });
  return buildNativeDamageBatch(
    { ...input, turn: currentState.turn, phase: GamePhase.WeaponAttack },
    (output) =>
      emitAerospaceDamage(
        {
          unitId: targetId,
          sourceUnitId: attackerId,
          state: target.state,
          arc: hit.arc,
          isTAC: hit.isTAC,
          damage,
          groundedDropShip: true,
          pilotSkill: ship.piloting,
          diceRoller: d6Roller,
        },
        output,
      ),
  );
}

export function resolveNativeAttackHitEvents(
  input: INativeAttackHit &
    INativeDamageBatch & {
      readonly attackerPosition: IHexCoordinate | undefined;
    },
): readonly IGameEvent[] | null {
  const combat = input.targetState.combatState;
  if (combat?.kind === 'vehicle') {
    return buildNativeDamageBatch(
      { ...input, phase: GamePhase.WeaponAttack },
      (output) => emitVehicleAttackHit(input, combat.state, output),
    );
  }
  if (combat?.kind === 'proto') {
    return buildNativeDamageBatch(input, (output) =>
      emitProtoMechAttackHit(input, combat.state, output, input.history),
    );
  }
  if (combat?.kind === 'aero') {
    const ship = groundedDropshipTarget(input.targetState);
    // Other aircraft already have an incoming arc. Only a grounded ship
    // needs the shooter on the board to compute its side from the center.
    let shipHit: IGroundedDropshipHitResult | undefined;
    if (ship) {
      if (!input.attackerPosition) {
        throw new TypeError(
          'Grounded DropShip hit requires an attacker position',
        );
      }
      shipHit = rollGroundedDropshipHit({
        ...ship,
        attackerPosition: input.attackerPosition,
        d6Roller: input.d6Roller,
      });
    }
    return buildNativeDamageBatch(input, (output) =>
      emitAerospaceAttackHit(input, combat.state, output, shipHit),
    );
  }
  return null;
}
