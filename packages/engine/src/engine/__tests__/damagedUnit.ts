import {
  createCriticalHitResolvedEvent,
  createDamageAppliedEvent,
} from '@/utils/gameplay/gameEvents';

/** Damage recorded on a unit in a running battle, as a hit would record it. */
import type { InteractiveSession } from '../InteractiveSession';

import { recordEvent } from './recordEvent';

/** Destroy a system slot: an actuator, or a sensor. */
export function loseSystem(
  session: InteractiveSession,
  unitId: string,
  location: string,
  componentName: string,
  componentType = 'actuator',
): void {
  recordEvent(session, (game, sequence) =>
    createCriticalHitResolvedEvent({
      gameId: game.id,
      sequence,
      turn: game.currentState.turn,
      phase: game.currentState.phase,
      unitId,
      location,
      slotIndex: 0,
      componentType,
      componentName,
      effect: `${componentName} destroyed`,
      destroyed: true,
    }),
  );
}

export function loseLocation(
  session: InteractiveSession,
  unitId: string,
  location: string,
): void {
  recordEvent(session, (game, sequence) =>
    createDamageAppliedEvent({
      gameId: game.id,
      sequence,
      turn: game.currentState.turn,
      unitId,
      location,
      damage: 60,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    }),
  );
}
