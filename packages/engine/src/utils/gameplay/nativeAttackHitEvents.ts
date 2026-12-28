/**
 * Resolve one family-specific hit into the same ordered events for a
 * session and a standalone simulation. Only the caller owns the live state.
 * The runner's private state cannot be used as an event-sourced session.
 */
import type {
  FiringArc,
  IGameEvent,
  IGameUnit,
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  IUnitDestroyedPayload,
  IWeaponAttackData,
  VehicleAttackDirection,
} from '@/types/gameplay';

import { GameEventType, GamePhase } from '@/types/gameplay';

import type { ArmorHitKind } from './damage/specialArmor';

import {
  type IGroundedDropshipHitResult,
  rollGroundedDropshipHit,
} from './aerospace/groundedDropshipHit';
import { groundedDropshipTarget } from './aerospace/groundedDropshipTarget';
import { calledFacing } from './calledShots';
import { type D6Roller, type DiceRoller, roll2d6 } from './diceTypes';
import { firingArcToString } from './firingArc';
import {
  emitAerospaceAttackHit,
  emitAerospaceDamage,
} from './gameSessionAerospaceAttackResolution';
import { buildUnitDestroyedEventOnce } from './gameSessionAttackResolutionHelpers';
import { emitProtoMechAttackHit } from './gameSessionProtoMechAttackResolution';
import {
  emitPlatoonAttackHit,
  emitSquadAttackHit,
} from './gameSessionSmallUnitResolution';
import { emitVehicleAttackHit } from './gameSessionVehicleAttackResolution';

export interface INativeAttackHit {
  readonly attackerId: string;
  readonly targetId: string;
  readonly targetState: IUnitGameState;
  /** Where the blow comes from, for targets whose sides it picks. */
  readonly attackerPosition?: IHexCoordinate;
  /** The rules put the blow on the front wherever the attacker stands. */
  readonly fromFront?: boolean;
  /** The shooter of a weapon attack, whose abilities reach the criticals. */
  readonly attackerState?: IUnitGameState;
  readonly roster?: readonly IGameUnit[];
  readonly weaponId: string;
  readonly weaponData: IWeaponAttackData;
  readonly attackRollTotal: number;
  readonly toHitNumber: number;
  /** What a glancing blow adds to the critical rolls. */
  readonly glancingModifier?: number;
  /** A later group of a shot whose first group has hit already. */
  readonly laterHit?: boolean;
  readonly attackDirection: VehicleAttackDirection;
  readonly ammoBinId?: string | null;
  readonly diceRoller: DiceRoller;
  readonly d6Roller: D6Roller;
  /** A physical attack or a fall, not a shot. */
  readonly physical?: boolean;
  /** A gas cloud, which open ground does not double on a platoon. */
  readonly gas?: boolean;
  /** Inside a vehicle or building: no open ground, but the air counts. */
  readonly indoors?: boolean;
  /**
   * A blast, which harms a platoon twice as much and every trooper of a squad.
   * It finds a platoon in the open always, or as the ground has it.
   */
  readonly areaEffect?: 'open' | 'terrain';
  /**
   * What the hit is to armor where the weapon does not tell: an explosion's
   * blast, a homing round's direct hit, or null for a blow with no damage
   * type, such as a mine's.
   */
  readonly hitKind?: ArmorHitKind | null;
  /** The location struck makes a vehicle roll nothing for its motive system. */
  readonly sparesMotive?: boolean;
  /** A lance blow, which may pierce the armor it leaves. */
  readonly lance?: boolean;
  /** A melee blow that takes off the rotor of a VTOL it hits. */
  readonly destroysRotor?: boolean;
  /**
   * One turn's hit of an attached squad on its vehicle; `critical` for battle
   * armor, whose hit always rolls for a critical.
   */
  readonly swarm?: { readonly critical: boolean };
  /** The board, for what the target stands on or falls into. */
  readonly grid?: IHexGrid;
}

export interface INativeHitEventWriter {
  readonly gameId: string;
  readonly turn: number;
  readonly phase: GamePhase;
  readonly nextSequence: number;
  /** The battle before this damage. */
  readonly history: readonly IGameEvent[];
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
    phase: input.phase,
    history,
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
          location: { direction: hit.direction, total: hit.roll.total },
          unit: ship,
          damage,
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
  if (combat?.kind === 'platoon') {
    return buildNativeDamageBatch(input, (output) =>
      emitPlatoonAttackHit(input, combat.state, output),
    );
  }
  if (combat?.kind === 'squad') {
    return buildNativeDamageBatch(input, (output) =>
      emitSquadAttackHit(input, output),
    );
  }
  if (combat?.kind === 'proto') {
    return buildNativeDamageBatch(input, (output) =>
      emitProtoMechAttackHit(input, combat.state, output),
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
        facing: calledFacing(ship.facing, input.weaponData.calledShotDirection),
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

/** Units whose own owners pick the hit location and apply the damage. */
export function hasNativeHitTable(
  unit: Pick<IUnitGameState, 'combatState'> | undefined,
): boolean {
  return unit?.combatState !== undefined;
}

/**
 * Resolve melee damage to a unit that is not a 'Mech. MegaMek 48fcb2f64 asks
 * the struck unit for the location (`TWGameManager.java:12503` punch, `:12796`
 * kick, `:13246` club), and `Tank.rollHitLocation` (`Tank.java:1314`) uses the
 * same table as for a shot from that side. So this is the family's weapon hit
 * without the shot: `PhysicalAttackResolved` already reports the strike.
 * Returns null for units that take damage on the 'Mech locations.
 */
export function resolveNativeMeleeHitEvents(input: {
  readonly gameId: string;
  readonly turn: number;
  readonly history: readonly IGameEvent[];
  readonly roster?: readonly IGameUnit[];
  readonly attackerId: string;
  readonly attackerPosition: IHexCoordinate | undefined;
  readonly targetState: IUnitGameState;
  readonly damage: number;
  readonly hitArc: FiringArc;
  readonly d6Roller: D6Roller;
  readonly grid?: IHexGrid;
  readonly lance?: boolean;
  readonly gas?: boolean;
  readonly indoors?: boolean;
  readonly fromFront?: boolean;
  readonly areaEffect?: INativeAttackHit['areaEffect'];
  readonly hitKind?: ArmorHitKind | null;
  readonly destroysRotor?: boolean;
  readonly sparesMotive?: boolean;
  /** The physical phase when left out. */
  readonly phase?: GamePhase;
}): readonly IGameEvent[] | null {
  const { d6Roller, damage, hitArc, targetState } = input;
  const phase = input.phase ?? GamePhase.PhysicalAttack;
  const hit = resolveNativeAttackHitEvents({
    ...input,
    phase,
    targetId: targetState.id,
    weaponId: 'melee',
    weaponData: { weaponId: 'melee', weaponName: 'Melee', damage, heat: 0 },
    physical: true,
    attackRollTotal: 0,
    toHitNumber: 0,
    attackDirection: firingArcToString(hitArc),
    diceRoller: () => roll2d6(d6Roller),
  });
  return (
    hit
      ?.filter((event) => event.type !== GameEventType.AttackResolved)
      .map((event, index) => ({
        ...event,
        phase,
        sequence: input.history.length + index,
      })) ?? null
  );
}
