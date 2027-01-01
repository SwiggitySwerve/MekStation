/**
 * Legacy campaign adoption: the offer is made only for a storage-rehydrated
 * copy the server does not hold. A campaign created this session is new, not
 * legacy. What the server does with the copy is in campaignAdoptRoute.test.ts
 * and campaignAdoptOrder.test.ts.
 */

import { evaluateCampaignAdoptionOffer } from '@/lib/campaign/authority/campaignAdoptionOffer';

describe('evaluateCampaignAdoptionOffer', () => {
  const base = {
    campaignId: 'campaign-a',
    browserCampaignId: 'campaign-a',
    rehydratedCampaignId: 'campaign-a',
    serverLookup: 'absent' as const,
  };

  it('offers adoption for a rehydrated copy the server does not hold', () => {
    expect(evaluateCampaignAdoptionOffer(base)).toEqual({ kind: 'adoptable' });
  });

  it('does not offer adoption when the server already holds the campaign', () => {
    expect(
      evaluateCampaignAdoptionOffer({ ...base, serverLookup: 'found' }),
    ).toEqual({ kind: 'already-adopted' });
  });

  it('treats an in-session creation as new rather than legacy', () => {
    // No rehydration mark: this campaign was made this session and has no
    // prior history to import. Offering adoption would route a brand-new
    // campaign away from its journal-native genesis.
    expect(
      evaluateCampaignAdoptionOffer({ ...base, rehydratedCampaignId: null }),
    ).toEqual({ kind: 'no-legacy-copy' });
  });

  it('ignores a rehydrated copy of some other campaign', () => {
    expect(
      evaluateCampaignAdoptionOffer({
        ...base,
        browserCampaignId: 'campaign-b',
        rehydratedCampaignId: 'campaign-b',
      }),
    ).toEqual({ kind: 'no-legacy-copy' });
  });
});
