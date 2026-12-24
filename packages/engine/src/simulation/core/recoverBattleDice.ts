/**
 * Rebuild the development battle's accepted d6 stream. Host captures put
 * each batch on the first event, so an event prefix needs no live roller.
 */
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { PSRTrigger } from '@/types/gameplay/PSRTriggerCodes';

import { SeededD6Roller } from './SeededD6Roller';
import { SeededRandom } from './SeededRandom';

/** Piloting checks whose events also carried their own dice in older logs. */
const COPIED_DICE_CHECKS: readonly unknown[] = [
  PSRTrigger.OutOfControl,
  PSRTrigger.MASCFailure,
  PSRTrigger.SuperchargerFailure,
];

/**
 * Whether this event's `rolls` repeat dice its batch already holds: vehicle
 * motive damage, and the control, MASC and supercharger rolls of logs saved
 * when those events kept a copy. The first event of a batch holds the batch.
 */
export function repeatsBatchDice(
  event: IGameEvent,
  opensBatch: boolean,
): boolean {
  // emitVehicleAttackHit emits this *after* AttackResolved. Its two local
  // dice describe the damage and are already in the batch capture.
  if (event.type === GameEventType.MotiveDamaged) return true;
  return (
    !opensBatch &&
    event.type === GameEventType.PSRResolved &&
    COPIED_DICE_CHECKS.includes(
      (event.payload as { reasonCode?: unknown }).reasonCode,
    )
  );
}

/**
 * `commands` gives a campaign record's batches. A local log marks the first
 * event of each batch with its size instead.
 */
export function recoverBattleDice(
  session: IGameSession,
  commands?: readonly { readonly through: number }[],
): SeededRandom {
  const { houseRules, seed } = session.config;
  if (!houseRules || seed == null)
    throw new Error('A recorded battle seed is required');
  const cursor = new SeededRandom(seed);
  const dice = new SeededD6Roller(cursor);
  // The first command's batch follows the two opening events.
  const starts =
    commands && new Set([2, ...commands.map(({ through }) => through + 1)]);
  for (const [index, event] of session.events.entries()) {
    const opensBatch = starts
      ? starts.has(index)
      : 'localBatchSize' in event.payload;
    if (repeatsBatchDice(event, opensBatch)) continue;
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
