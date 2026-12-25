import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import {
  type ICampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { processAutoAwards, getEligiblePersonnel } from '../autoAwardEngine';

// =============================================================================
// Fixture helpers
// =============================================================================

/**
 * Builds a minimal ICampaignRosterEntry for store population.
 * status defaults to Active; override for KIA/MIA/Wounded tests.
 */
function makeEntry(
  id: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId: id,
    pilotName: overrides.pilotName ?? 'Test Pilot',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date('3020-01-01'),
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    ...overrides,
  };
}

function clearStores(): void {
  useCampaignRosterStore.setState({
    pilots: [],
    units: [],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
    campaignId: null,
  });
  usePilotStore.setState({ pilots: [] });
}

function createTestCampaign(overrides?: Partial<ICampaign>): ICampaign {
  const options = {
    ...createDefaultCampaignOptions(),
    automaticAwards: true,
    autoAwardConfig: createDefaultAutoAwardConfig(),
  };

  return {
    id: 'campaign-test',
    name: 'Test Campaign',
    currentDate: new Date('3025-06-15'),
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    options,
    campaignType: CampaignType.MERCENARY,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
    // Per canonicalize-unit-combat-state PR-A: required ICampaign field.
    unitCombatStates: overrides?.unitCombatStates ?? {},
  };
}

// =============================================================================
// Tests
// =============================================================================

describe('autoAwardEngine', () => {
  let campaign: ICampaign;

  beforeEach(() => {
    campaign = createTestCampaign();
  });

  afterEach(() => {
    clearStores();
  });

  describe('processAutoAwards', () => {
    it('grants nothing to a roster-only person with no vault pilot', () => {
      useCampaignRosterStore.setState({
        pilots: [makeEntry('person-test', { campaignKills: 10 })],
        units: [],
        missions: [],
        activeMissionId: null,
        missionCount: 0,
        campaignId: 'campaign-test',
      });
      // The vault store stays empty, so the pilot resolves to null.

      const events = processAutoAwards(campaign, 'manual', campaignDayStores);
      expect(events).toEqual([]);
    });
  });

  describe('getEligiblePersonnel', () => {
    it('filters correctly — returns { entry, pilot } pairs', () => {
      const config = {
        ...createDefaultAutoAwardConfig(),
        enablePosthumous: false,
      };

      const entries: ICampaignRosterEntry[] = [
        makeEntry('active-pilot', {
          status: CampaignPilotStatus.Active,
          primaryRole: CampaignPersonnelRole.PILOT,
        }),
        makeEntry('kia-pilot', {
          status: CampaignPilotStatus.KIA,
          primaryRole: CampaignPersonnelRole.PILOT,
        }),
        makeEntry('civilian', {
          status: CampaignPilotStatus.Active,
          primaryRole: CampaignPersonnelRole.DEPENDENT,
        }),
      ];
      const pilotsByPilotId = new Map<string, IPilot>();

      const eligible = getEligiblePersonnel(entries, pilotsByPilotId, config);

      // Return type is { entry, pilot }[] — extract pilotId to identify
      const eligibleIds = eligible.map(({ entry }) => entry.pilotId);
      expect(eligibleIds).toContain('active-pilot');
      expect(eligibleIds).not.toContain('civilian');
      expect(eligibleIds).not.toContain('kia-pilot');
    });

    it('pilot field is null for all entries in PR2 (no vault join yet)', () => {
      const config = createDefaultAutoAwardConfig();

      const entries: ICampaignRosterEntry[] = [
        makeEntry('some-pilot', {
          status: CampaignPilotStatus.Active,
          primaryRole: CampaignPersonnelRole.PILOT,
        }),
      ];
      // Empty map → pilot resolves to null for all entries.
      const pilotsByPilotId = new Map<string, IPilot>();

      const eligible = getEligiblePersonnel(entries, pilotsByPilotId, config);

      expect(eligible.length).toBe(1);
      // PR2 transitional: vault join not yet wired — pilot always null
      expect(eligible[0].pilot).toBeNull();
    });

    it('includes dead personnel when enablePosthumous=true', () => {
      const config = {
        ...createDefaultAutoAwardConfig(),
        enablePosthumous: true,
      };

      const entries: ICampaignRosterEntry[] = [
        makeEntry('kia-pilot', {
          status: CampaignPilotStatus.KIA,
          primaryRole: CampaignPersonnelRole.PILOT,
        }),
      ];
      const pilotsByPilotId = new Map<string, IPilot>();

      const eligible = getEligiblePersonnel(entries, pilotsByPilotId, config);

      expect(eligible.map(({ entry }) => entry.pilotId)).toContain('kia-pilot');
    });

    it('excludes all civilian roles', () => {
      const config = createDefaultAutoAwardConfig();

      const civilianRoles = [
        CampaignPersonnelRole.DEPENDENT,
        CampaignPersonnelRole.CIVILIAN_OTHER,
        CampaignPersonnelRole.MERCHANT,
        CampaignPersonnelRole.TEACHER,
      ];

      const entries: ICampaignRosterEntry[] = civilianRoles.map((role, index) =>
        makeEntry(`civilian-${index}`, {
          status: CampaignPilotStatus.Active,
          primaryRole: role,
        }),
      );
      const pilotsByPilotId = new Map<string, IPilot>();

      const eligible = getEligiblePersonnel(entries, pilotsByPilotId, config);

      expect(eligible).toEqual([]);
    });

    it('includes all combat roles', () => {
      const config = createDefaultAutoAwardConfig();

      const combatRoles = [
        CampaignPersonnelRole.PILOT,
        CampaignPersonnelRole.AEROSPACE_PILOT,
        CampaignPersonnelRole.VEHICLE_DRIVER,
        CampaignPersonnelRole.SOLDIER,
      ];

      const entries: ICampaignRosterEntry[] = combatRoles.map((role, index) =>
        makeEntry(`combat-${index}`, {
          status: CampaignPilotStatus.Active,
          primaryRole: role,
        }),
      );
      const pilotsByPilotId = new Map<string, IPilot>();

      const eligible = getEligiblePersonnel(entries, pilotsByPilotId, config);

      expect(eligible.length).toBe(combatRoles.length);
    });

    it('includes all support roles (they are not civilians)', () => {
      const config = createDefaultAutoAwardConfig();

      const supportRoles = [
        CampaignPersonnelRole.TECH,
        CampaignPersonnelRole.DOCTOR,
        CampaignPersonnelRole.MEDIC,
        CampaignPersonnelRole.ADMIN_COMMAND,
      ];

      const entries: ICampaignRosterEntry[] = supportRoles.map((role, index) =>
        makeEntry(`support-${index}`, {
          status: CampaignPilotStatus.Active,
          primaryRole: role,
        }),
      );
      const pilotsByPilotId = new Map<string, IPilot>();

      const eligible = getEligiblePersonnel(entries, pilotsByPilotId, config);

      expect(eligible.length).toBe(supportRoles.length);
    });

    it('excludes non-active personnel', () => {
      const config = createDefaultAutoAwardConfig();

      // Use non-Active CampaignPilotStatus values (Wounded, MIA — no ON_LEAVE/RETIRED
      // in CampaignPilotStatus; both map to non-Active for this check).
      const entries: ICampaignRosterEntry[] = [
        makeEntry('person-0', {
          status: CampaignPilotStatus.Wounded,
          primaryRole: CampaignPersonnelRole.PILOT,
        }),
        makeEntry('person-1', {
          status: CampaignPilotStatus.MIA,
          primaryRole: CampaignPersonnelRole.PILOT,
        }),
        makeEntry('person-2', {
          status: CampaignPilotStatus.Critical,
          primaryRole: CampaignPersonnelRole.PILOT,
        }),
      ];
      const pilotsByPilotId = new Map<string, IPilot>();

      const eligible = getEligiblePersonnel(entries, pilotsByPilotId, config);

      expect(eligible).toEqual([]);
    });
  });
});
