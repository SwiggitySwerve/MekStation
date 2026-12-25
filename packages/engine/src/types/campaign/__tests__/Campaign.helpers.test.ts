/**
 * Campaign.test.ts - Comprehensive tests for Campaign aggregate
 *
 * Tests cover:
 * - Helper functions (units, missions by status)
 */

import type { IForce } from '../Force';
import type { IFinances } from '../IFinances';

import {
  type ICampaign,
  type IMission,
  getAllUnits,
  getMissionsByStatus,
  createDefaultCampaignOptions,
  createCampaign,
} from '../Campaign';
import { CampaignType } from '../CampaignType';
import { MissionStatus, ForceRole, FormationLevel } from '../enums';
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

function createTestMission(
  id: string,
  name: string,
  status: MissionStatus = MissionStatus.PENDING,
): IMission {
  return {
    id,
    name,
    status,
    type: 'mission',
    systemId: 'Unknown System',
    scenarioIds: [],
    createdAt: '2026-01-26T10:00:00Z',
    updatedAt: '2026-01-26T10:00:00Z',
  };
}

function createTestCampaign(): ICampaign {
  const forces = new Map<string, IForce>();
  forces.set(
    'force-root',
    createTestForce(
      'force-root',
      'Root Force',
      undefined,
      ['force-1', 'force-2'],
      [],
    ),
  );
  forces.set(
    'force-1',
    createTestForce(
      'force-1',
      'Alpha Lance',
      'force-root',
      [],
      ['unit-1', 'unit-2'],
    ),
  );
  forces.set(
    'force-2',
    createTestForce(
      'force-2',
      'Beta Lance',
      'force-root',
      [],
      ['unit-3', 'unit-4'],
    ),
  );

  const missions = new Map<string, IMission>();
  missions.set(
    'mission-1',
    createTestMission('mission-1', 'Raid Mission', MissionStatus.ACTIVE),
  );
  missions.set(
    'mission-2',
    createTestMission('mission-2', 'Defense Mission', MissionStatus.PENDING),
  );
  missions.set(
    'mission-3',
    createTestMission('mission-3', 'Completed Mission', MissionStatus.SUCCESS),
  );

  const finances: IFinances = {
    transactions: [],
    balance: new Money(1000000),
  };

  return {
    id: 'campaign-001',
    name: "Wolf's Dragoons",
    currentDate: new Date('3025-01-01'),
    factionId: 'mercenary',
    forces,
    rootForceId: 'force-root',
    missions,
    finances,
    factionStandings: {},
    shoppingList: { items: [] },
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    campaignStartDate: new Date('3025-01-01'),
    createdAt: '2026-01-26T10:00:00Z',
    updatedAt: '2026-01-26T10:00:00Z',
    // Per canonicalize-unit-combat-state PR-A: required ICampaign field.
    unitCombatStates: {},
  };
}

// =============================================================================
// ICampaign Interface Tests
// =============================================================================

describe('Helper Functions', () => {
  describe('getAllUnits', () => {
    it('should collect all unit IDs from force tree', () => {
      const campaign = createTestCampaign();
      const units = getAllUnits(campaign);

      expect(units).toHaveLength(4);
      expect(units).toContain('unit-1');
      expect(units).toContain('unit-2');
      expect(units).toContain('unit-3');
      expect(units).toContain('unit-4');
    });

    it('should return empty array when root force not found', () => {
      const campaign = {
        ...createCampaign('Test', 'mercenary'),
        rootForceId: 'non-existent',
      };

      expect(getAllUnits(campaign)).toHaveLength(0);
    });

    it('should not include duplicate unit IDs', () => {
      const forces = new Map<string, IForce>();
      forces.set(
        'force-root',
        createTestForce(
          'force-root',
          'Root',
          undefined,
          ['force-1'],
          ['unit-1'],
        ),
      );
      forces.set(
        'force-1',
        createTestForce(
          'force-1',
          'Child',
          'force-root',
          [],
          ['unit-1', 'unit-2'],
        ),
      );

      const campaign = {
        ...createCampaign('Test', 'mercenary'),
        forces,
        rootForceId: 'force-root',
      };

      const units = getAllUnits(campaign);
      expect(units).toHaveLength(2);
    });
  });

  describe('getMissionsByStatus', () => {
    it('should filter by status', () => {
      const campaign = createTestCampaign();

      const active = getMissionsByStatus(campaign, MissionStatus.ACTIVE);
      expect(active).toHaveLength(1);
      expect(active[0].name).toBe('Raid Mission');

      const pending = getMissionsByStatus(campaign, MissionStatus.PENDING);
      expect(pending).toHaveLength(1);
      expect(pending[0].name).toBe('Defense Mission');
    });
  });
});
