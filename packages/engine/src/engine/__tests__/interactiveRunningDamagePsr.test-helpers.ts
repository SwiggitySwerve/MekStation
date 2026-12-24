import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  GameEventType,
  type GameSide,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHex,
  type IHexGrid,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';

/** Damage a unit takes through real critical-hit events. */
export interface IDamageSpec {
  readonly gyroHits?: number;
  readonly hip?: boolean;
}
export const HIP_AND_GYRO: IDamageSpec = { gyroHits: 1, hip: true };

/**
 * Append the critical-hit events that give `unitId` the damage. State is
 * re-derived from events on every append, so do this before any direct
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

export function makeGrid(
  terrain: Readonly<Record<string, string>> = {},
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -6; q <= 6; q++) {
    for (let r = -6; r <= 6; r++) {
      const key = `${q},${r}`;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: terrain[key] ?? TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  return { config: { radius: 6 }, hexes };
}

export function makeUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}

export function psrTuples(events: readonly IGameEvent[]) {
  return events
    .filter((event) => event.type === GameEventType.PSRTriggered)
    .map((event) => {
      const payload = event.payload as IPSRTriggeredPayload;
      return [
        payload.reasonCode,
        payload.additionalModifier,
        payload.triggerSource,
      ];
    });
}
