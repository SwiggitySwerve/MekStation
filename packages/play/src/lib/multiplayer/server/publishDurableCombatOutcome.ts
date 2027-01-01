/** Publish only a pending durable outcome; consumption owns its receipt. */
import { offerCombatOutcome } from '@/engine/combatOutcomeBus';

import type { IMatchStore } from './IMatchStore';
import type { ServerMatchHostOutcomePublisher } from './ServerMatchHostOutcomePublisher';

import { hasCombatOutcomeOutbox } from './IMatchStore';

/**
 * False only when a listener failed: the row stays pending and a running host
 * offers it again. With nobody listening there is nothing to repeat. A pending
 * row of an ended battle, which gets no host, is offered once with each server
 * start (`MatchRecovery.ts`).
 */
export async function publishDurableCombatOutcome(
  store: IMatchStore,
  matchId: string,
  host?: ServerMatchHostOutcomePublisher,
): Promise<boolean> {
  if (!hasCombatOutcomeOutbox(store)) return true;
  const record = await store.getCombatOutcomeOutbox(matchId);
  if (record == null) return true;
  host?.useDurableOutcome();
  if (record.publishedAt != null) return true;
  const event = { matchId: record.matchId, outcome: record.outcome };
  const answer = host
    ? host.notifyFromStore(event)
    : offerCombatOutcome(event, new Set());
  if (answer === 'failed') return false;
  if (answer === 'taken')
    await store.markCombatOutcomePublished(matchId, record.outcomeId);
  return true;
}
