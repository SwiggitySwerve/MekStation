import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';

import {
  GameEventType,
  type IGameConfig,
  type IGameSession,
  type IGameEvent,
  type IAttackInvalidPayload,
} from '@/types/gameplay';
import { nowIso, type IServerMessage } from '@/types/multiplayer/Protocol';
import { attackRefusal } from '@/utils/gameplay/attackRefusal';

import { hidesInformation } from './fogMatchAdmission';
import { matchesReceiptEvents } from './matchCommandBatch';

type Status = Pick<
  Extract<IServerMessage, { kind: 'OrderStatus' }>,
  'result' | 'reason'
>;

/** A receipt proves that the engine recorded a decision. It may be a refusal. */
function decision(events: readonly IGameEvent[], config: IGameConfig): Status {
  // End Phase can resolve earlier declarations. Their failures say nothing
  // about the order that advanced the phase, and may be hidden from its author.
  const [invalid] = events;
  if (!invalid || !events.every((event) => event.type === invalid.type))
    return { result: 'accepted' };
  if (invalid.type === GameEventType.AttackInvalid) {
    // A range or arc reason locates a hidden target. Never forward diagnostics.
    const payload = invalid.payload as IAttackInvalidPayload;
    return {
      result: 'refused',
      reason: attackRefusal(hidesInformation(config) ? {} : payload),
    };
  }
  if (invalid.type === GameEventType.MovementInvalid)
    return { result: 'refused', reason: 'That move was not possible.' };
  return { result: 'accepted' };
}

export function orderReceiptMessage(
  matchId: string,
  intentId: string,
  events: readonly IGameEvent[],
  config: IGameConfig,
): IServerMessage {
  const answer = decision(events, config);
  const base = { matchId, intentId, ts: nowIso() };
  return answer.result === 'refused'
    ? { ...base, kind: 'Error', code: 'INVALID_INTENT', reason: answer.reason! }
    : { ...base, kind: 'IntentAck' };
}

/** Read only the authenticated player's own human commands. No delivery
 * cursor, history generation or phase can prove that this order landed. */
export async function orderStatus(
  store: IMatchStore,
  session: IGameSession,
  matchId: string,
  playerId: string,
  intentId: string,
  journal: boolean,
): Promise<Status> {
  if (!journal || !store.getCommandReceipt) return { result: 'unconfirmed' };
  const receipt = await store.getCommandReceipt(matchId, intentId);
  if (!receipt || receipt.actorId !== playerId || !receipt.intentFingerprint) {
    const undone = await store.hasSupersededCommand?.(
      matchId,
      intentId,
      playerId,
    );
    return { result: undone ? 'undone' : 'missed' };
  }
  // A saved batch may still be waiting for the live session to adopt it.
  if (session.events.length <= receipt.lastRevision)
    return { result: 'unconfirmed' };
  const events = await store.getEvents(
    matchId,
    receipt.firstRevision,
    receipt.lastRevision,
  );
  if (!matchesReceiptEvents(receipt, events)) return { result: 'unconfirmed' };
  return decision(events, session.config);
}
