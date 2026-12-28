/**
 * Campaign.test.ts - Comprehensive tests for Campaign aggregate
 *
 * Tests cover:
 * - Factory functions (createCampaign, createDefaultCampaignOptions)
 */

import { createDefaultCampaignOptions, createCampaign } from '../Campaign';

describe('Factory Functions', () => {
  describe('createDefaultCampaignOptions', () => {
    it('should create new instance each time', () => {
      const options1 = createDefaultCampaignOptions();
      const options2 = createDefaultCampaignOptions();

      expect(options1).not.toBe(options2);
      expect(options1).toEqual(options2);
    });
  });

  describe('createCampaign', () => {
    it('should create campaign with required fields', () => {
      const campaign = createCampaign("Wolf's Dragoons", 'mercenary');

      expect(campaign.name).toBe("Wolf's Dragoons");
      expect(campaign.factionId).toBe('mercenary');
      expect(campaign.currentDate).toBeInstanceOf(Date);
      // Per PR4: personnel is no longer on ICampaign — roster store owns it.
      expect(campaign.forces).toBeInstanceOf(Map);
      expect(campaign.missions).toBeInstanceOf(Map);
      expect(campaign.finances).toBeDefined();
      expect(campaign.options).toBeDefined();
    });

    it('should create campaign with default options', () => {
      const campaign = createCampaign('Test', 'mercenary');

      expect(campaign.options.healingRateMultiplier).toBe(1.0);
      expect(campaign.options.salaryMultiplier).toBe(1.0);
    });

    it('should merge custom options with defaults', () => {
      const campaign = createCampaign('Test', 'mercenary', {
        startingFunds: 10000000,
        salaryMultiplier: 1.5,
      });

      expect(campaign.options.startingFunds).toBe(10000000);
      expect(campaign.options.salaryMultiplier).toBe(1.5);
      expect(campaign.options.healingRateMultiplier).toBe(1.0); // Default preserved
    });

    it('should set starting balance from options', () => {
      const campaign = createCampaign('Test', 'mercenary', {
        startingFunds: 5000000,
      });

      expect(campaign.finances.balance.amount).toBe(5000000);
    });

    it('should generate unique IDs', () => {
      const campaign1 = createCampaign('Test1', 'mercenary');
      const campaign2 = createCampaign('Test2', 'mercenary');

      expect(campaign1.id).not.toBe(campaign2.id);
      expect(campaign1.rootForceId).not.toBe(campaign2.rootForceId);
    });

    it('should set campaign start date', () => {
      const campaign = createCampaign('Test', 'mercenary');

      expect(campaign.campaignStartDate).toBeInstanceOf(Date);
    });
  });
});
