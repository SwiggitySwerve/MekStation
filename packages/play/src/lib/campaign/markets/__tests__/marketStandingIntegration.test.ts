import type { ICampaign } from '@/types/campaign/Campaign';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { FactionStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';
import { Money } from '@/types/campaign/Money';

import {
  getContractNegotiationModifier,
  getContractPayMultiplier,
} from '../marketStandingIntegration';

describe('marketStandingIntegration', () => {
  const mockCampaign: ICampaign = {
    id: 'test',
    name: 'Test',
    currentDate: new Date('3025-01-01'),
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    createdAt: '2025-01-01',
    updatedAt: '2025-01-01',
    // Per canonicalize-unit-combat-state PR-A: required ICampaign field.
    unitCombatStates: {},
  };

  const atRegard = (regard: number, track = true): ICampaign => ({
    ...mockCampaign,
    options: { ...mockCampaign.options, trackFactionStanding: track },
    factionStandings: {
      Davion: {
        factionId: 'Davion',
        regard,
        level: FactionStandingLevel.LEVEL_4,
        accoladeLevel: 0,
        censureLevel: 0,
        history: [],
      },
    },
  });
  const effects = (campaign: ICampaign, faction: string) => [
    getContractPayMultiplier(campaign, faction),
    getContractNegotiationModifier(campaign, faction),
  ];

  it("applies the employer's level", () => {
    expect(effects(atRegard(55), 'Davion')).toEqual([1.2, 4]);
    expect(effects(atRegard(-55), 'Davion')).toEqual([0.6, -4]);
  });

  it('is neutral for a faction not met, or with tracking off', () => {
    expect(effects(atRegard(55), 'Kurita')).toEqual([1, 0]);
    expect(effects(atRegard(55, false), 'Davion')).toEqual([1, 0]);
  });
});
