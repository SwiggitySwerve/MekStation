/**
 * The durable membership port production passes to the campaign socket. A
 * separate module rather than a default in the bind function: a default would
 * reach for SQLite from every test that binds a socket. A socket bound without
 * a port admits on the room code alone.
 */

import {
  activeCampaignSessionMembership,
  bindCampaignSessionParticipant,
  isRevokedCampaignSessionParticipant,
  revokeCampaignSessionParticipant,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';

import type { ICampaignSessionMembershipPort } from './bindCampaignSyncConnection';

/** The production port. */
export function createCampaignSessionMembershipPort(): ICampaignSessionMembershipPort {
  return {
    isActive: (campaignId, sessionId, participantId) =>
      activeCampaignSessionMembership(campaignId, sessionId, participantId) !==
      null,
    isRevoked: isRevokedCampaignSessionParticipant,
    // The store's answer, refusals included, goes back whole: the caller
    // decides.
    bind: (input) =>
      bindCampaignSessionParticipant({
        ...input,
        boundAt: new Date().toISOString(),
      }),
    revoke: revokeCampaignSessionParticipant,
  };
}
