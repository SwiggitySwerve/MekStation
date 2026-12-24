import type { ICoopSession } from '@/types/campaign/CoopSession';

export type CampaignViewerRole = 'gm' | 'player';

export type CampaignAuthorityReason =
  | 'single-player-owner'
  | 'coop-host'
  | 'coop-guest';

export interface ICampaignAuthority {
  readonly role: CampaignViewerRole;
  readonly reason: CampaignAuthorityReason;
  readonly canUseGmControls: boolean;
  readonly canViewGmPrivateLedger: boolean;
  readonly canViewPlayerLedger: boolean;
}

/**
 * What the viewer may do with a campaign. `hostsSession` says whether this
 * browser really hosts a host-mode session: the saved record says 'host' to
 * every profile that opens it, so screens pass `useHostsCoopSession`. It is
 * ignored for a solo campaign and for a guest.
 */
export function resolveCampaignAuthorityFromSession(
  coopSession?: ICoopSession,
  hostsSession = true,
): ICampaignAuthority {
  if (!coopSession) {
    return {
      role: 'gm',
      reason: 'single-player-owner',
      canUseGmControls: true,
      canViewGmPrivateLedger: true,
      canViewPlayerLedger: true,
    };
  }

  if (coopSession.mode === 'host' && hostsSession) {
    return {
      role: 'gm',
      reason: 'coop-host',
      canUseGmControls: true,
      canViewGmPrivateLedger: true,
      canViewPlayerLedger: true,
    };
  }

  return {
    role: 'player',
    reason: 'coop-guest',
    canUseGmControls: false,
    canViewGmPrivateLedger: false,
    canViewPlayerLedger: true,
  };
}

/** Whether the viewer is offered the campaign's GM controls. */
export function canUseCampaignGmControls(
  coopSession?: ICoopSession,
  hostsSession = true,
): boolean {
  return resolveCampaignAuthorityFromSession(coopSession, hostsSession)
    .canUseGmControls;
}
