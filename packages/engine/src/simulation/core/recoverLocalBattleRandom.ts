/**
 * Local battle random evidence. A local GameEngine battle draws from two
 * seeded streams. The first event of each batch after launch records its
 * length and both cumulative draw counts. This distinguishes a complete
 * action with no draws from an incomplete save or a lost dice batch.
 */
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import {
  LocalBattleRandomError,
  readLocalRandomStamp,
  type ILocalRandomStamp,
} from '@/lib/events/replay/LocalRandomStamp';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';

import { recoverBattleDice, repeatsBatchDice } from './recoverBattleDice';
import { SeededD6Roller } from './SeededD6Roller';
import { SeededRandom } from './SeededRandom';

export {
  LOCAL_RANDOM_STAMP_KEYS,
  LocalBattleRandomError,
  readLocalRandomStamp,
  type ILocalRandomStamp,
} from '@/lib/events/replay/LocalRandomStamp';

interface ILocalBattleRandom {
  /** The AI decision stream at its recorded position. */
  readonly random: SeededRandom;
  /** The dice stream at its recorded position; `d6Roller` advances it. */
  readonly dice: SeededRandom;
  readonly d6Roller: D6Roller;
  readonly aiDraws: number;
  readonly diceDraws: number;
}

function exactly<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw new LocalBattleRandomError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

function readEventStamp(event: IGameEvent): ILocalRandomStamp | undefined {
  const payload = event.payload as unknown as Record<string, unknown>;
  if ('intentId' in payload)
    throw new LocalBattleRandomError('A server-stamped event is not local');
  const stamp = readLocalRandomStamp(payload);
  if (event.type === GameEventType.MotiveDamaged && stamp)
    throw new LocalBattleRandomError('Stamped vehicle damage dice');
  // An unstamped copy of its batch's dice is not a batch of its own.
  if (repeatsBatchDice(event, stamp !== undefined)) return undefined;
  if (
    !stamp &&
    (payload.rolls !== undefined ||
      'diceDraws' in payload ||
      'localBatchSize' in payload)
  )
    throw new LocalBattleRandomError('Dice recorded outside a local stamp');
  if (
    event.type === GameEventType.InitiativeRolled &&
    (stamp?.rolls?.length ?? 0) < 4
  )
    throw new LocalBattleRandomError('Initiative dice are not recorded');
  return stamp;
}

/** The dice a check kept as its own; undefined for any other event. */
function keptDice(event: IGameEvent): readonly number[] | undefined {
  return event.type === GameEventType.PSRResolved &&
    repeatsBatchDice(event, false)
    ? (event.payload as { rolls?: readonly number[] }).rolls
    : undefined;
}

/**
 * Resume a local battle's dice and AI streams where its log stops. Refuses
 * networked or server-stamped logs, malformed or backwards stamps, initiative
 * without its dice, and dice the recorded seed did not deal.
 */
export function recoverLocalBattleRandom(
  session: IGameSession,
): ILocalBattleRandom {
  const { houseRules, seed } = session.config;
  if (!houseRules || typeof seed !== 'number' || !Number.isFinite(seed))
    throw new LocalBattleRandomError('A recorded battle seed is required');
  if (session.hostPeerId || session.guestPeerId || session.sideOwners)
    throw new LocalBattleRandomError('A networked battle is not local');
  let aiDraws = 0;
  let diceDraws = 0;
  let nextBatch = 2;
  // Before 24 December 2026 a check that opened its batch and kept its own
  // dice left the batch without a stamp. The next stamp holds those dice.
  let kept: number[] | undefined;
  if (
    session.events[0]?.type !== GameEventType.GameCreated ||
    session.events[1]?.type !== GameEventType.GameStarted
  )
    throw new LocalBattleRandomError('Incomplete local battle launch');
  for (const [index, event] of session.events.entries()) {
    const stamp = readEventStamp(event);
    if (index < nextBatch) {
      if (stamp) throw new LocalBattleRandomError('Overlapping local batches');
      continue;
    }
    if (!stamp) {
      const dice = keptDice(event);
      if (!kept && !dice)
        throw new LocalBattleRandomError('Missing local batch');
      kept = [...(kept ?? []), ...(dice ?? [])];
      nextBatch = index + 1;
      continue;
    }
    if (kept?.some((die, at) => die !== stamp.rolls?.[at]))
      throw new LocalBattleRandomError(
        'Kept dice disagree with the next local batch',
      );
    kept = undefined;
    if (stamp.localBatchSize > session.events.length - index)
      throw new LocalBattleRandomError('Incomplete local batch');
    nextBatch = index + stamp.localBatchSize;
    if (stamp.aiDraws < aiDraws)
      throw new LocalBattleRandomError('Local AI draws did not advance');
    aiDraws = stamp.aiDraws;
    diceDraws += stamp.rolls?.length ?? 0;
    if (stamp.diceDraws !== diceDraws)
      throw new LocalBattleRandomError(
        'Local dice count disagrees with its recorded batch',
      );
  }
  if (kept) throw new LocalBattleRandomError('Missing local batch');
  const dice = exactly(() => recoverBattleDice(session));
  if (exactly(() => dice.drawCount()) !== diceDraws)
    throw new LocalBattleRandomError('Local dice count disagrees');
  return {
    random: exactly(() => SeededRandom.atDrawCount(seed, aiDraws)),
    dice,
    d6Roller: new SeededD6Roller(dice).asD6Roller(),
    aiDraws,
    diceDraws,
  };
}
