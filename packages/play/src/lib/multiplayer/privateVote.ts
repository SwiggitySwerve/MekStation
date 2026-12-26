import type { IIntentPayload } from '@/types/multiplayer/Protocol';

/** These decisions belong to one side and must never be sent again automatically. */
export function isPrivateVote(
  intent: IIntentPayload,
): intent is Extract<IIntentPayload, { kind: 'Concede' | 'DeclineConcede' }> {
  return intent.kind === 'Concede' || intent.kind === 'DeclineConcede';
}
