/**
 * The funds corrections this browser sent to a co-op host and has no answer
 * to. Each is kept from before it is sent until the server's receipt, so that a
 * reloaded page can ask again with the same intent, which the server carries
 * out at most once. A kept correction is never sent by itself, holds no
 * credential and gives no right to send it.
 */

import type { ICampaignApplyGmInterventionIntent } from '@/types/campaign/CampaignSync';

import { CampaignHostIntentSchema } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

export interface IUnansweredCorrection {
  readonly campaignId: string;
  readonly intentId: string;
  /** What was sent, to whom and as whom; null when the copy is damaged. */
  readonly sent: {
    readonly matchId: string;
    readonly playerId: string;
    readonly intent: ICampaignApplyGmInterventionIntent;
  } | null;
}

type Sent = NonNullable<IUnansweredCorrection['sent']>;

/** What the connection sends, so that a kept copy it would refuse is damaged. */
const SentSchema = CampaignHostIntentSchema.pick({
  matchId: true,
  playerId: true,
  intent: true,
});

const prefix = (campaignId: string): string =>
  `mekstation:unanswered-correction:v1:${encodeURIComponent(campaignId)}:`;
const listeners = new Set<() => void>();
/** Tells the pages here that something about the kept corrections changed. */
export const noteCorrections = (): void =>
  [...listeners].forEach((listener) => listener());

function sentFrom(
  text: string | null,
  campaignId: string,
  intentId: string,
): Sent | null {
  try {
    const sent = SentSchema.safeParse(JSON.parse(text ?? 'null')).data;
    if (sent?.intent.kind !== 'ApplyGmIntervention') return null;
    const { matchId, playerId, intent } = sent;
    return intent.campaignId === campaignId && intent.intentId === intentId
      ? { matchId, playerId, intent }
      : null;
  } catch {
    return null;
  }
}

/** One key for each, so that two windows never write over each other's. */
export function unansweredCorrections(
  campaignId: string,
): IUnansweredCorrection[] {
  if (typeof window === 'undefined') return [];
  try {
    const storage = window.localStorage;
    const start = prefix(campaignId);
    return Array.from({ length: storage.length }, (_, at) => storage.key(at))
      .filter((key) => key !== null)
      .filter((key) => key.startsWith(start))
      .sort()
      .map((key) => {
        const intentId = key.slice(start.length);
        const sent = sentFrom(storage.getItem(key), campaignId, intentId);
        return { campaignId, intentId, sent };
      });
  } catch {
    // Without storage nothing was kept, and nothing is sent either.
    return [];
  }
}

/** Keeps a correction that is about to be sent. False: there is no room. */
export function keepCorrection(sent: Sent): boolean {
  const { campaignId, intentId } = sent.intent;
  try {
    window.localStorage.setItem(
      prefix(campaignId) + intentId,
      JSON.stringify(sent),
    );
  } catch {
    return false;
  }
  noteCorrections();
  return true;
}

export function forgetCorrection({
  campaignId,
  intentId,
}: Pick<IUnansweredCorrection, 'campaignId' | 'intentId'>): void {
  try {
    window.localStorage.removeItem(prefix(campaignId) + intentId);
  } catch {
    // Still kept: sent again, it only gets the same receipt.
    logger.warn('Could not remove an answered correction from the browser');
  }
  noteCorrections();
}

/** Calls `listener` after a change here or in another window. */
export function subscribeUnansweredCorrections(
  listener: () => void,
): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}
