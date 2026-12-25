import type { ICoopSession } from '@/types/campaign/CoopSession';

/**
 * Whether the viewer is offered the campaign's GM controls. `hostsSession` says
 * whether this browser really hosts a host-mode session: the saved record says
 * 'host' to every profile that opens it, so screens pass `useHostsCoopSession`.
 * It is ignored for a solo campaign and for a guest.
 */
export function canUseCampaignGmControls(
  coopSession?: ICoopSession,
  hostsSession = true,
): boolean {
  return !coopSession || (coopSession.mode === 'host' && hostsSession);
}
