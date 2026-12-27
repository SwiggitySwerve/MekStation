import { describe, it, expect } from '@jest/globals';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { getEligiblePersonnel } from '@/lib/campaign/awards/planAutoAwards';
import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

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

// =============================================================================
// Tests
// =============================================================================

describe('autoAwardEngine', () => {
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
