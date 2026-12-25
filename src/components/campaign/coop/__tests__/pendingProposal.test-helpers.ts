import type { IPendingProposal } from '@/lib/multiplayer/server/CampaignGmArbiter';

/** A guest's proposal waiting for the host, as the arbiter lists it. */
export function pendingProposal(
  id: string,
  kind = 'SpendFunds',
): IPendingProposal {
  return {
    proposal: {
      proposalId: id,
      campaignId: 'campaign-1',
      proposingPlayerId: 'guest-player',
      ts: '2026-09-02T10:00:00.000Z',
      intent: {
        kind,
        campaignId: 'campaign-1',
        intentId: `intent-${id}`,
        payload:
          kind === 'AdvanceDay' ? { days: 1 } : { amount: 1, reason: 'x' },
      },
    },
    balanceAtSubmit: 600_000,
    relevantStanding: null,
    effectSummary: `Proposal ${id}`,
  } as unknown as IPendingProposal;
}
