/**
 * Whether the campaign server says the game master is away, per transport.
 *
 * Kept from the moment a transport is in use, not from when a page binds to
 * it: any page can open the transport, and the server says it only on a join
 * and on a change. The answer to every accepted join corrects it.
 */

import type { ICampaignSyncTransport } from './campaignSyncTransport';

interface IGmAway {
  away: boolean;
  readonly listeners: Set<(away: boolean) => void>;
}

const watched = new WeakMap<ICampaignSyncTransport, IGmAway>();

/** Starts listening; a transport already watched stays as it is. */
export function trackCampaignGmAway(transport: ICampaignSyncTransport): void {
  if (watched.has(transport)) return;
  const entry: IGmAway = { away: false, listeners: new Set() };
  watched.set(transport, entry);
  transport.onFrame((message) => {
    if (message.kind !== 'MatchPaused' && message.kind !== 'MatchResumed')
      return;
    entry.away = message.kind === 'MatchPaused';
    [...entry.listeners].forEach((listener) => listener(entry.away));
  });
}

/** Tells `listener` the present answer and every change; returns the stop. */
export function subscribeCampaignGmAway(
  transport: ICampaignSyncTransport,
  listener: (away: boolean) => void,
): () => void {
  const entry = watched.get(transport);
  if (!entry) return () => undefined;
  entry.listeners.add(listener);
  listener(entry.away);
  return () => {
    entry.listeners.delete(listener);
  };
}
