/**
 * A mine's harm to a vehicle, a ProtoMech or a platoon, as the events of the unit's own
 * owners, for the battle session and the simulator alike.
 */
import type {
  IGameEvent,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { FiringArc, GameEventType, type GamePhase } from '@/types/gameplay';

import { DAMAGE_PER_INFERNO_MISSILE } from '../damage/targetHeat';
import { type D6Roller, roll2d6 } from '../diceTypes';
import {
  emitMotiveDamage,
  emitVehicleInfernoHit,
} from '../gameSessionVehicleAttackResolution';
import { applyMotiveDamageToState } from '../motiveDamage';
import {
  buildNativeDamageBatch,
  resolveNativeAttackHitEvents,
  resolveNativeMeleeHitEvents,
} from '../nativeAttackHitEvents';
import { motiveRollFor } from '../vehicleDamage';
import { MOTIVE_SIDE_MODIFIER } from '../vehicleHitLocation';

export interface IVehicleMineInput {
  readonly gameId: string;
  readonly turn: number;
  readonly phase: GamePhase;
  readonly history: readonly IGameEvent[];
  readonly roster?: readonly IGameUnit[];
  readonly unit: IUnitGameState;
  readonly d6Roller: D6Roller;
  readonly grid?: IHexGrid;
}

/**
 * One blow on the front hit location table (`Minefield.TO_HIT_SIDE`). `hex` is
 * the mined hex, whose ground counts for a platoon, when the unit's recorded
 * position may be further along its move.
 */
export function mineBlow(
  input: IVehicleMineInput,
  damage: number,
  hex?: IHexCoordinate,
): readonly IGameEvent[] {
  const unit = hex ? { ...input.unit, position: hex } : input.unit;
  return (
    resolveNativeMeleeHitEvents({
      ...input,
      attackerId: unit.id,
      attackerPosition: unit.position,
      targetState: unit,
      damage,
      hitArc: FiringArc.Front,
    }) ?? []
  );
}

/** One inferno missile of a mine. */
export function vehicleMineInferno(
  input: IVehicleMineInput,
): readonly IGameEvent[] {
  const { unit, phase } = input;
  if (unit.combatState?.kind !== 'vehicle') return [];
  const vehicle = unit.combatState.state;
  return buildNativeDamageBatch(
    { ...input, targetId: unit.id, attackerId: unit.id },
    (output) =>
      emitVehicleInfernoHit(
        {
          attackerId: unit.id,
          targetId: unit.id,
          targetState: unit,
          roster: input.roster,
          d6Roller: input.d6Roller,
        },
        vehicle,
        output,
      ),
  ).map((event) => ({ ...event, phase }));
}

/** The inferno missiles of a mine on a ProtoMech. */
export function protoMechMineInfernos(
  input: IVehicleMineInput,
  missiles: number,
): readonly IGameEvent[] {
  const { unit, phase, d6Roller, history } = input;
  const events =
    resolveNativeAttackHitEvents({
      ...input,
      attackerId: unit.id,
      attackerPosition: unit.position,
      targetId: unit.id,
      targetState: unit,
      weaponId: 'inferno-mine',
      weaponData: {
        weaponId: 'inferno-mine',
        weaponName: 'SRM',
        mode: 'Heat',
        damage: missiles * DAMAGE_PER_INFERNO_MISSILE,
        heat: 0,
      },
      attackRollTotal: 0,
      toHitNumber: 0,
      attackDirection: 'front',
      diceRoller: () => roll2d6(d6Roller),
    }) ?? [];
  // The mine is no shot; the field's own event reports it.
  return events
    .filter(({ type }) => type !== GameEventType.AttackResolved)
    .map((event, index) => ({
      ...event,
      phase,
      sequence: history.length + index,
    }));
}

/**
 * The motive roll after a mine, with a side hit's modifier
 * (TWGameManager.java:8165-8171; `vehicleMotiveDamage` :31569-31642).
 */
export function vehicleMineMotive(
  input: IVehicleMineInput,
): readonly IGameEvent[] {
  const { unit, phase } = input;
  if (unit.combatState?.kind !== 'vehicle') return [];
  const vehicle = unit.combatState.state;
  const roll = motiveRollFor(
    vehicle,
    { motiveModifier: MOTIVE_SIDE_MODIFIER.left },
    {
      diceRoller: input.d6Roller,
      armoredMotiveSystem: input.roster?.find((entry) => entry.id === unit.id)
        ?.vehicleInit?.armoredMotiveSystem,
    },
  );
  if (!roll) return [];
  return buildNativeDamageBatch(
    { ...input, targetId: unit.id, attackerId: unit.id },
    (output) => {
      emitMotiveDamage(
        unit.id,
        roll,
        vehicle.motive,
        applyMotiveDamageToState(vehicle.motive, roll),
        output,
      );
      return undefined;
    },
  ).map((event) => ({ ...event, phase }));
}
