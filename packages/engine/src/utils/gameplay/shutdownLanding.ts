import {
  GamePhase,
  type ICombatLog,
  type IGameEvent,
  type IHexGrid,
} from '@/types/gameplay';

import { type D6Roller, roll2d6 } from './diceTypes';
import { emitVehicleForcedLanding } from './gameSessionVehicleAttackResolution';
import { buildNativeDamageBatch } from './nativeAttackHitEvents';

/**
 * The forced landing of a flying VTOL or WiGE that was just shut down, with its
 * driving roll, crash damage and destruction (MegaMek 48fcb2f64
 * TWGameManager.java:19255-19266). Empty for a unit on the ground.
 */
export function shutdownLandingEvents(
  log: ICombatLog,
  unitId: string,
  { d6Roller, grid }: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): readonly IGameEvent[] {
  const unit = log.currentState.units[unitId];
  if (unit?.combatState?.kind !== 'vehicle') return [];
  const vehicle = unit.combatState.state;
  if ((vehicle.altitude ?? 0) <= 0) return [];
  const { turn } = log.currentState;
  const phase = GamePhase.Movement;
  return buildNativeDamageBatch(
    {
      gameId: log.id,
      turn,
      phase,
      history: log.events,
      targetId: unitId,
      attackerId: unitId,
    },
    (output) =>
      emitVehicleForcedLanding(
        {
          attackerId: unitId,
          targetId: unitId,
          targetState: unit,
          roster: log.units,
          grid,
          weaponId: 'shutdown-crash',
          weaponData: {
            weaponId: 'shutdown-crash',
            weaponName: 'Crash',
            damage: 0,
            heat: 0,
          },
          attackRollTotal: 0,
          toHitNumber: 0,
          attackDirection: 'front',
          diceRoller: () => roll2d6(d6Roller),
          d6Roller,
          physical: true,
        },
        vehicle,
        output,
      ),
  ).map((event) => ({ ...event, phase }));
}
