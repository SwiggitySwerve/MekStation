/**
 * Campaign grant scope canonicalization and membership (design D5).
 *
 * Pins: values outside the closed scope vocabulary are typed-rejected;
 * grantAllowsScope is exact-string membership
 * (no team:/player: prefix wildcards); a campaign-only grant does not
 * see gm.
 */

import { CampaignGrantError } from '@/lib/campaign/grants/ICampaignGrantStore';

import {
  canonicalizeGrantScopes,
  createGmGrantScopes,
  grantAllowsScope,
} from '../campaignGrantGuards';

describe('canonicalizeGrantScopes', () => {
  it('rejects values outside the closed campaign-event scope vocabulary', () => {
    try {
      canonicalizeGrantScopes(['campaign', 'lance:alpha']);
      throw new Error('expected invalid-scopes');
    } catch (error) {
      expect(error).toBeInstanceOf(CampaignGrantError);
      if (error instanceof CampaignGrantError) {
        expect(error.code).toBe('invalid-scopes');
      }
    }
  });
});

describe('grantAllowsScope', () => {
  const gmGrant = {
    scopes: createGmGrantScopes(['team:alpha', 'player:bob']),
  };
  const campaignOnly = {
    scopes: canonicalizeGrantScopes(['campaign']),
  };
  const teamGrant = {
    scopes: canonicalizeGrantScopes(['team:alpha']),
  };

  it('gm grant sees gm, campaign, and team/player members of its set', () => {
    expect(gmGrant.scopes).toEqual([
      'campaign',
      'gm',
      'player:bob',
      'team:alpha',
    ]);
    expect(grantAllowsScope(gmGrant, 'gm')).toBe(true);
    expect(grantAllowsScope(gmGrant, 'campaign')).toBe(true);
    expect(grantAllowsScope(gmGrant, 'team:alpha')).toBe(true);
    expect(grantAllowsScope(gmGrant, 'player:bob')).toBe(true);
  });

  it('a campaign-only grant does not see gm', () => {
    expect(grantAllowsScope(campaignOnly, 'campaign')).toBe(true);
    expect(grantAllowsScope(campaignOnly, 'gm')).toBe(false);
  });

  it('matches team: and player: by exact string, not prefix', () => {
    expect(grantAllowsScope(teamGrant, 'team:alpha')).toBe(true);
    expect(grantAllowsScope(teamGrant, 'team:alpha-2')).toBe(false);
    expect(grantAllowsScope(teamGrant, 'team:alph')).toBe(false);
    expect(grantAllowsScope(teamGrant, 'player:alpha')).toBe(false);
    expect(grantAllowsScope(gmGrant, 'team:bravo')).toBe(false);
    expect(grantAllowsScope(gmGrant, 'player:alice')).toBe(false);
  });
});
