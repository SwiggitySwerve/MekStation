/**
 * Campaign.test.ts - Comprehensive tests for Campaign aggregate
 *
 * Tests cover:
 * - ICampaign interface structure
 * - ICampaignOptions interface structure
 * - IMission interface structure
 * - Helper functions (personnel, forces, units, balance, missions)
 * - Type guards (isCampaign, isCampaignOptions, isMission)
 * - Factory functions (createCampaign, createMission, createDefaultCampaignOptions)
 * - Integration tests (campaign with personnel + forces + finances)
 */

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';

import { createDefaultCampaignOptions } from '../Campaign';

// =============================================================================
// Test Fixtures
// =============================================================================

// =============================================================================
// ICampaign Interface Tests
// =============================================================================

describe('ICampaignOptions Interface', () => {
  describe('interface structure', () => {
    it('should have all personnel options', () => {
      const options = createDefaultCampaignOptions();

      expect(options.healingRateMultiplier).toBe(1.0);
      expect(options.salaryMultiplier).toBe(1.0);
      expect(options.healingWaitingPeriod).toBe(1);
      expect(options.medicalSystem).toBe(MedicalSystem.STANDARD);
      expect(options.maxPatientsPerDoctor).toBe(25);
      expect(options.xpPerMission).toBe(1);
      expect(options.xpPerKill).toBe(1);
      expect(options.trackTimeInService).toBe(true);
      expect(options.useEdge).toBe(true);
    });

    it('should have all financial options', () => {
      const options = createDefaultCampaignOptions();

      expect(options.startingFunds).toBe(0);
      expect(options.maintenanceCostMultiplier).toBe(1.0);
      expect(options.repairCostMultiplier).toBe(1.0);
      expect(options.acquisitionCostMultiplier).toBe(1.0);
      expect(options.payForMaintenance).toBe(true);
      expect(options.payForRepairs).toBe(true);
      expect(options.payForSalaries).toBe(true);
      expect(options.payForAmmunition).toBe(true);
      expect(options.maintenanceCycleDays).toBe(7);
      expect(options.useLoanSystem).toBe(true);
    });

    it('should have all combat options', () => {
      const options = createDefaultCampaignOptions();

      expect(options.allowPilotCapture).toBe(true);
      expect(options.autoEject).toBe(true);
      expect(options.playWithoutQuirks).toBe(false);
    });

    it('should have all force options', () => {
      const options = createDefaultCampaignOptions();

      expect(options.maxUnitsPerLance).toBe(4);
      expect(options.maxLancesPerCompany).toBe(3);
      expect(options.enforceFormationRules).toBe(false);
      expect(options.allowMixedFormations).toBe(true);
      expect(options.requireForceCommanders).toBe(false);
      expect(options.useCombatTeams).toBe(false);
    });

    it('should have all general options', () => {
      const options = createDefaultCampaignOptions();

      expect(options.dateFormat).toBe('yyyy-MM-dd');
      expect(options.useFactionRules).toBe(false);
      expect(options.techLevel).toBe(3);
      expect(options.limitByYear).toBe(true);
      expect(options.allowClanEquipment).toBe(true);
      expect(options.useRandomEvents).toBe(false);
    });
  });
});
