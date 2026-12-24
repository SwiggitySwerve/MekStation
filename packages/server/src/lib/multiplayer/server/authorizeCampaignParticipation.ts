import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import type { IErrorCode } from '@/types/multiplayer/Protocol';

export interface ICampaignParticipationBaseline {
  readonly playerId: string;
  readonly role: 'host' | 'guest';
  readonly revision: number;
}

const baselines = new WeakMap<object, ICampaignParticipationBaseline>();

export function captureCampaignConnectionBaseline(
  socket: object,
  baseline: ICampaignParticipationBaseline,
): void {
  baselines.set(socket, baseline);
}

/**
 * Why this connection may not send a force pick now, or null when it may.
 * Whose force is whose is decided by `decideMissionForce`, not here.
 */
export function participationConnectionRefusal(
  socket: object,
  entry: Pick<ICampaignHostRegistryEntry, 'revision'>,
  verifiedPlayerId: string,
): { readonly code: IErrorCode; readonly reason: string } | null {
  const baseline = baselines.get(socket);
  if (!baseline || baseline.playerId !== verifiedPlayerId)
    return { code: 'AUTH_REJECTED', reason: 'rebind-required' };
  if (baseline.revision !== entry.revision)
    return { code: 'INVALID_INTENT', reason: 'stale-revision' };
  return null;
}
