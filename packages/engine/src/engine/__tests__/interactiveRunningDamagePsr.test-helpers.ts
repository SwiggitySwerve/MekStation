import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { type IGameSession } from '@/types/gameplay';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
export {
  makeGrid,
  makeUnit,
  psrTuples,
} from './interactiveTerrainPsr.test-helpers';

/** Damage a unit takes through real critical-hit events. */
export interface IDamageSpec {
  readonly gyroHits?: number;
  readonly hip?: boolean;
}
export const HIP_AND_GYRO: IDamageSpec = { gyroHits: 1, hip: true };

/**
 * Append the critical-hit events that give `unitId` the damage. An append to
 * unowned, unstamped state refolds the log, so do this before any direct
 * position or facing patch.
 */
export function withDamage(
  session: IGameSession,
  unitId: string,
  damage: IDamageSpec,
): IGameSession {
  const crits: { componentType: string; componentName: string; at: string }[] =
    [];
  for (let hit = 0; hit < (damage.gyroHits ?? 0); hit++) {
    crits.push({
      componentType: 'gyro',
      componentName: 'gyro',
      at: 'center_torso',
    });
  }
  if (damage.hip) {
    crits.push({
      componentType: 'actuator',
      componentName: ActuatorType.HIP,
      at: 'left_leg',
    });
  }
  return crits.reduce(
    (next, crit, index) =>
      appendEvent(
        next,
        createCriticalHitResolvedEvent({
          gameId: next.id,
          sequence: next.events.length,
          turn: next.currentState.turn,
          phase: next.currentState.phase,
          unitId,
          location: crit.at,
          slotIndex: index,
          componentType: crit.componentType,
          componentName: crit.componentName,
          effect: 'damaged',
          destroyed: true,
        }),
      ),
    session,
  );
}
