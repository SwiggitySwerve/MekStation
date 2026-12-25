/**
 * What a slide writes to the vehicle itself through the vehicle damage
 * owners: the motive roll, and the events those owners record.
 */
import {
  GamePhase,
  type IGameEvent,
  type IGameSession,
  type IVehicleCombatState,
} from '@/types/gameplay';

import type { ISlideBattle } from './gameSessionSlideBattle';

import { roll2d6 } from './diceTypes';
import { appendEvent } from './gameSessionEvents';
import { emitMotiveDamage } from './gameSessionVehicleAttackResolution';
import { applyMotiveDamageToState } from './motiveDamage';
import {
  buildNativeDamageBatch,
  type INativeAttackHit,
  type INativeHitEventWriter,
} from './nativeAttackHitEvents';
import { motiveRollFor } from './vehicleDamage';

/** Events a vehicle damage owner writes, stamped with the phase of `battle`. */
export function appendVehicleEvents(
  session: IGameSession,
  battle: ISlideBattle,
  write: (
    params: INativeAttackHit,
    vehicle: IVehicleCombatState,
    output: INativeHitEventWriter,
  ) => ReturnType<Parameters<typeof buildNativeDamageBatch>[1]>,
): IGameSession {
  const { unitId, grid, d6Roller } = battle;
  const unit = session.currentState.units[unitId];
  if (unit?.combatState?.kind !== 'vehicle' || unit.destroyed) return session;
  const vehicle = unit.combatState.state;
  const { turn } = session.currentState;
  const phase = battle.phase ?? GamePhase.Movement;
  const params: INativeAttackHit = {
    attackerId: unitId,
    targetId: unitId,
    targetState: unit,
    roster: session.units,
    grid,
    weaponId: 'skid',
    weaponData: { weaponId: 'skid', weaponName: 'Skid', damage: 0, heat: 0 },
    attackRollTotal: 0,
    toHitNumber: 0,
    attackDirection: 'front',
    diceRoller: () => roll2d6(d6Roller),
    d6Roller,
    physical: true,
  };
  return buildNativeDamageBatch(
    {
      gameId: session.id,
      turn,
      phase,
      history: session.events,
      targetId: unitId,
      attackerId: unitId,
    },
    (output) => write(params, vehicle, output),
  )
    .map((event): IGameEvent => ({ ...event, phase }))
    .reduce(appendEvent, session);
}

/** A failed skid rolls on the motive damage table (MovePathHandler.java:3649). */
export function appendMotiveRoll(
  session: IGameSession,
  battle: ISlideBattle,
): IGameSession {
  return appendVehicleEvents(session, battle, (params, vehicle, output) => {
    const roll = motiveRollFor(
      vehicle,
      { motiveModifier: 0 },
      {
        diceRoller: battle.d6Roller,
        armoredMotiveSystem: params.roster?.find(
          (unit) => unit.id === battle.unitId,
        )?.vehicleInit?.armoredMotiveSystem,
      },
    );
    if (roll) {
      emitMotiveDamage(
        battle.unitId,
        roll,
        vehicle.motive,
        applyMotiveDamageToState(vehicle.motive, roll),
        output,
      );
    }
    return undefined;
  });
}
