/**
 * Rebuild the development battle's accepted d6 stream. Host captures put
 * each batch on the first event, so an event prefix needs no live roller.
 * @spec openspec/specs/game-session-management/spec.md
 */
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';

import { SeededD6Roller } from './SeededD6Roller';
import { SeededRandom } from './SeededRandom';

export function recoverBattleDice(session: IGameSession): SeededRandom {
  const { houseRules, seed } = session.config;
  if (!houseRules || seed == null)
    throw new Error('A recorded battle seed is required');
  const cursor = new SeededRandom(seed);
  const dice = new SeededD6Roller(cursor);
  for (const event of session.events) {
    // emitVehicleAttackHit emits this *after* AttackResolved. Its two
    // local dice describe the damage and are already in the batch capture.
    if (event.type === GameEventType.MotiveDamaged) continue;
    const rolls = (event.payload as { rolls?: unknown }).rolls;
    if (rolls === undefined) continue;
    if (
      !Array.isArray(rolls) ||
      !rolls.length ||
      rolls.some((roll) => dice.rollD6() !== roll)
    )
      throw new Error('Recorded dice disagree with the opening seed');
  }
  return cursor;
}
