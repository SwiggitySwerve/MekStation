import {
  hasParticipantStore,
  isParticipantStoreReady,
} from '@/lib/events/storeCapabilityPorts';

import type { IMatchStore } from '../IMatchStore';

/**
 * Whether this player holds the active `gm` seat for the match's campaign
 * session. That row is written at co-op creation (`seat: 'gm'`) and is the
 * durable GM identity; `hostPlayerId` alone is also the tactical host and
 * would migrate. Read through the match store's optional participant port, so
 * host migration never value-imports SQLite.
 *
 * Positive evidence only: missing port, unreadied capability DB, or no active
 * `gm` row all answer false so host migration runs as usual.
 */
export function isDurableCampaignGmSeat(
  store: IMatchStore,
  input: {
    readonly matchId: string;
    readonly campaignId: string;
    readonly playerId: string;
  },
): boolean {
  if (!hasParticipantStore(store) || !isParticipantStoreReady(store)) {
    return false;
  }
  const membership = store.activeCampaignSessionMembership(
    input.campaignId,
    input.matchId,
    input.playerId,
  );
  return membership !== null && membership.seat === 'gm';
}
