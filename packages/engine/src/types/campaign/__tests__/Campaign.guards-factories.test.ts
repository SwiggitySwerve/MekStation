/**
 * Campaign.test.ts - Comprehensive tests for Campaign aggregate
 *
 * Tests cover:
 * - Factory functions (createCampaign, createMission, createDefaultCampaignOptions)
 */

import { createDefaultCampaignOptions, createCampaign } from '../Campaign';
import { MissionStatus } from '../enums';
import { createMission } from '../Mission';

describe('Factory Functions', () => {
  describe('createDefaultCampaignOptions', () => {
    it('should create options with default values', () => {
      const options = createDefaultCampaignOptions();

      expect(options.healingRateMultiplier).toBe(1.0);
      expect(options.salaryMultiplier).toBe(1.0);
      expect(options.startingFunds).toBe(0);
      expect(options.maxUnitsPerLance).toBe(4);
    });

    it('should create new instance each time', () => {
      const options1 = createDefaultCampaignOptions();
      const options2 = createDefaultCampaignOptions();

      expect(options1).not.toBe(options2);
      expect(options1).toEqual(options2);
    });
  });

  describe('createMission', () => {
    it('should create mission with required fields', () => {
      const mission = createMission({
        id: 'mission-1',
        name: 'Test Mission',
      });

      expect(mission.id).toBe('mission-1');
      expect(mission.name).toBe('Test Mission');
      expect(mission.status).toBe(MissionStatus.PENDING);
      expect(mission.createdAt).toBeDefined();
      expect(mission.updatedAt).toBeDefined();
    });

    it('should create mission with optional fields', () => {
      const mission = createMission({
        id: 'mission-1',
        name: 'Test Mission',
        status: MissionStatus.ACTIVE,
        description: 'A test mission',
        startDate: '3025-06-15T00:00:00.000Z',
        systemId: 'hesperus-ii',
        scenarioIds: ['scenario-1'],
      });

      expect(mission.status).toBe(MissionStatus.ACTIVE);
      expect(mission.description).toBe('A test mission');
      expect(typeof mission.startDate).toBe('string');
      expect(mission.systemId).toBe('hesperus-ii');
      expect(mission.scenarioIds).toEqual(['scenario-1']);
    });

    it('should set timestamps', () => {
      const before = new Date().toISOString();
      const mission = createMission({ id: 'mission-1', name: 'Test' });
      const after = new Date().toISOString();

      expect(mission.createdAt >= before).toBe(true);
      expect(mission.createdAt <= after).toBe(true);
      expect(mission.updatedAt).toBe(mission.createdAt);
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
