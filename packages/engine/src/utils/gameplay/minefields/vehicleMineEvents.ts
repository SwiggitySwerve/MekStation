/**
 * A mine's damage to a vehicle, as the events of the vehicle's own owners, for
 * the battle session and the simulator alike.
 */
import type {
  IGameEvent,
  IGameUnit,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { FiringArc, type GamePhase } from '@/types/gameplay';

import type { D6Roller } from '../diceTypes';

import { emitMotiveDamage } from '../gameSessionVehicleAttackResolution';
import { applyMotiveDamageToState } from '../motiveDamage';
import {
  buildNativeDamageBatch,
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

/** One blow on the front hit location table (`Minefield.TO_HIT_SIDE`). */
export function vehicleMineBlow(
  input: IVehicleMineInput,
  damage: number,
): readonly IGameEvent[] {
  const { unit } = input;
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
