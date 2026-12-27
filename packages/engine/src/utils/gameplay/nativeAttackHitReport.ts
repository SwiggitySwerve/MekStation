/** The hit record the native small-unit and ProtoMech resolutions share. */
import type {
  INativeAttackHit,
  INativeHitEventWriter,
} from './nativeAttackHitEvents';

import { createAttackResolvedEvent } from './gameEvents';

/** Record that the shot hit, where, and what it did there. */
export function reportHit(
  input: INativeAttackHit,
  output: INativeHitEventWriter,
  location: string | undefined,
  damage: number,
  targetHeat?: number,
): void {
  output.emit(
    createAttackResolvedEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      attackerId: input.attackerId,
      targetId: input.targetId,
      weaponId: input.weaponId,
      roll: input.attackRollTotal,
      toHitNumber: input.toHitNumber,
      hit: true,
      location,
      damage,
      targetHeat,
      heat: input.weaponData.heat,
      attackerArc: input.attackDirection,
      ammoBinId: input.ammoBinId ?? null,
    }),
  );
}
