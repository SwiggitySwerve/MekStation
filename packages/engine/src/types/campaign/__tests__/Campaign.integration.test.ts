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

import type { IForce } from '../Force';

import {
  getTotalForces,
  getAllUnits,
  createDefaultCampaignOptions,
  createCampaignWithData,
} from '../Campaign';
import { ForceRole, FormationLevel } from '../enums';
import { Money } from '../Money';

// =============================================================================
// Test Fixtures
// =============================================================================

function createTestForce(
  id: string,
  name: string,
  parentForceId?: string,
  subForceIds: string[] = [],
  unitIds: string[] = [],
): IForce {
  return {
    id,
    name,
    parentForceId,
    subForceIds,
    unitIds,
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt: '2026-01-26T10:00:00Z',
    updatedAt: '2026-01-26T10:00:00Z',
  };
}

// =============================================================================
// ICampaign Interface Tests
// =============================================================================

describe('Integration Tests', () => {
  describe('campaign with personnel + forces + finances', () => {
    it('should support complex force hierarchies', () => {
      const forces = new Map<string, IForce>();
      forces.set(
        'battalion',
        createTestForce(
          'battalion',
          'Battalion',
          undefined,
          ['company-1', 'company-2'],
          [],
        ),
      );
      forces.set(
        'company-1',
        createTestForce(
          'company-1',
          'Company 1',
          'battalion',
          ['lance-1', 'lance-2'],
          [],
        ),
      );
      forces.set(
        'company-2',
        createTestForce('company-2', 'Company 2', 'battalion', ['lance-3'], []),
      );
      forces.set(
        'lance-1',
        createTestForce(
          'lance-1',
          'Lance 1',
          'company-1',
          [],
          ['unit-1', 'unit-2', 'unit-3', 'unit-4'],
        ),
      );
      forces.set(
        'lance-2',
        createTestForce(
          'lance-2',
          'Lance 2',
          'company-1',
          [],
          ['unit-5', 'unit-6', 'unit-7', 'unit-8'],
        ),
      );
      forces.set(
        'lance-3',
        createTestForce(
          'lance-3',
          'Lance 3',
          'company-2',
          [],
          ['unit-9', 'unit-10', 'unit-11', 'unit-12'],
        ),
      );

      const campaign = createCampaignWithData({
        id: 'campaign-1',
        name: 'Test',
        currentDate: new Date(),
        factionId: 'mercenary',
        forces,
        rootForceId: 'battalion',
        missions: new Map(),
        finances: { transactions: [], balance: Money.ZERO },
        options: createDefaultCampaignOptions(),
      });

      expect(getTotalForces(campaign)).toBe(6);
      expect(getAllUnits(campaign)).toHaveLength(12);
    });
  });
});
