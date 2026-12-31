/** Publish only a pending durable outcome; consumption owns its receipt. */
import { publishCombatOutcome } from '@/engine/combatOutcomeBus';

import type { IMatchStore } from './IMatchStore';
import type { ServerMatchHostOutcomePublisher } from './ServerMatchHostOutcomePublisher';

import { hasCombatOutcomeOutbox } from './IMatchStore';

/** True only when this attempt marked a consumed outcome. */
export async function publishDurableCombatOutcome(
  store: IMatchStore,
  matchId: string,
  host?: ServerMatchHostOutcomePublisher,
): Promise<boolean> {
  if (!hasCombatOutcomeOutbox(store)) return false;
  const record = await store.getCombatOutcomeOutbox(matchId);
  if (record == null) return false;
  host?.useDurableOutcome();
  if (record.publishedAt != null) return false;
  const event = { matchId: record.matchId, outcome: record.outcome };
  const consumed = host
    ? host.notifyFromStore(event)
    : publishCombatOutcome(event);
  if (!consumed) return false;
  await store.markCombatOutcomePublished(matchId, record.outcomeId);
  return true;
}
