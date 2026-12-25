import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  type IAward,
  AwardCategory,
  AwardRarity,
  CriteriaType,
} from '@/types/award/AwardInterfaces';
import { AutoAwardCategory } from '@/types/campaign/awards/autoAwardTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums';
import {
  type IPilot,
  PilotStatus,
  PilotType,
} from '@/types/pilot/PilotInterfaces';

import {
  checkKillAwards,
  checkScenarioAwards,
  checkTimeAwards,
  checkSkillAwards,
  checkRankAwards,
  checkInjuryAwards,
  checkAwardsForCategory,
  type ICheckerContext,
} from '../categoryCheckers';

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

function makeEntry(
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId: 'pilot-001',
    pilotName: 'Test Pilot',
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

function makePilot(overrides: Partial<IPilot> = {}): IPilot {
  return {
    id: 'pilot-001',
    name: 'Test Pilot',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    createdAt: '3000-01-01T00:00:00Z',
    updatedAt: '3025-01-01T00:00:00Z',
    ...overrides,
  };
}

function createMockAward(
  category: AutoAwardCategory,
  threshold: number,
  thresholdType: string,
  overrides?: Partial<IAward>,
): IAward {
  return {
    id: `award-${category}-${threshold}`,
    name: `Test ${category} Award`,
    description: `Test award for ${category}`,
    category: AwardCategory.Combat,
    rarity: AwardRarity.Common,
    icon: 'test-icon',
    criteria: {
      type: CriteriaType.TotalKills,
      threshold,
      description: `Test criteria for ${category}`,
    },
    repeatable: false,
    sortOrder: 0,
    autoGrantCriteria: {
      category,
      threshold,
      thresholdType,
      stackable: false,
    },
    ...overrides,
  };
}

describe('categoryCheckers', () => {
  describe('checkKillAwards', () => {
    it('grants multiple awards at different thresholds', () => {
      const entry = makeEntry({ campaignKills: 15 });
      const pilot = makePilot();
      const awards = [
        createMockAward(AutoAwardCategory.KILL, 5, 'kills'),
        createMockAward(AutoAwardCategory.KILL, 10, 'kills'),
        createMockAward(AutoAwardCategory.KILL, 20, 'kills'),
      ];

      const result = checkKillAwards(entry, pilot, awards);

      expect(result).toHaveLength(2);
    });

    it('ignores awards from other categories', () => {
      const entry = makeEntry({ campaignKills: 10 });
      const pilot = makePilot();
      const awards = [
        createMockAward(AutoAwardCategory.KILL, 5, 'kills'),
        createMockAward(AutoAwardCategory.SCENARIO, 5, 'missions'),
      ];

      const result = checkKillAwards(entry, pilot, awards);

      expect(result).toHaveLength(1);
    });

    it('returns empty when pilot is null (NPC SKIP)', () => {
      const entry = makeEntry({ campaignKills: 100 });
      const awards = [createMockAward(AutoAwardCategory.KILL, 5, 'kills')];

      const result = checkKillAwards(entry, null, awards);

      expect(result).toHaveLength(0);
    });
  });

  describe('checkScenarioAwards', () => {
    it('grants multiple scenario awards', () => {
      const entry = makeEntry({ campaignMissions: 30 });
      const pilot = makePilot();
      const awards = [
        createMockAward(AutoAwardCategory.SCENARIO, 10, 'missions'),
        createMockAward(AutoAwardCategory.SCENARIO, 20, 'missions'),
        createMockAward(AutoAwardCategory.SCENARIO, 40, 'missions'),
      ];

      const result = checkScenarioAwards(entry, pilot, awards);

      expect(result).toHaveLength(2);
    });

    it('returns empty when pilot is null (NPC SKIP)', () => {
      const entry = makeEntry({ campaignMissions: 100 });
      const awards = [
        createMockAward(AutoAwardCategory.SCENARIO, 1, 'missions'),
      ];

      expect(checkScenarioAwards(entry, null, awards)).toHaveLength(0);
    });
  });

  describe('checkTimeAwards', () => {
    it('grants award when years of service >= threshold', () => {
      const entry = makeEntry({ hireDate: new Date('3020-01-01') });
      const pilot = makePilot();
      const context: ICheckerContext = {
        currentDate: '3025-06-15',
        battles: [],
      };
      const awards = [createMockAward(AutoAwardCategory.TIME, 5, 'years')];

      const result = checkTimeAwards(entry, pilot, awards, context);

      expect(result).toHaveLength(1);
    });

    it('does not grant award when service < threshold', () => {
      const entry = makeEntry({ hireDate: new Date('3024-01-01') });
      const pilot = makePilot();
      const context: ICheckerContext = {
        currentDate: '3025-06-15',
        battles: [],
      };
      const awards = [createMockAward(AutoAwardCategory.TIME, 5, 'years')];

      const result = checkTimeAwards(entry, pilot, awards, context);

      expect(result).toHaveLength(0);
    });

    it('calculates years correctly with fractional years', () => {
      const entry = makeEntry({ hireDate: new Date('3020-01-01') });
      const pilot = makePilot();
      const context: ICheckerContext = {
        currentDate: '3025-06-15',
        battles: [],
      };
      const awards = [
        createMockAward(AutoAwardCategory.TIME, 5, 'years'),
        createMockAward(AutoAwardCategory.TIME, 6, 'years'),
      ];

      const result = checkTimeAwards(entry, pilot, awards, context);

      expect(result).toHaveLength(1);
    });

    it('returns empty when pilot is null (NPC SKIP)', () => {
      const entry = makeEntry({ hireDate: new Date('3000-01-01') });
      const context: ICheckerContext = {
        currentDate: '3025-06-15',
        battles: [],
      };
      const awards = [createMockAward(AutoAwardCategory.TIME, 1, 'years')];

      expect(checkTimeAwards(entry, null, awards, context)).toHaveLength(0);
    });
  });

  describe('checkSkillAwards', () => {
    it('grants gunnery award when gunnery <= threshold', () => {
      const entry = makeEntry();
      const pilot = makePilot({ skills: { gunnery: 3, piloting: 5 } });
      const awards = [
        createMockAward(AutoAwardCategory.SKILL, 4, 'skill_level', {
          autoGrantCriteria: {
            category: AutoAwardCategory.SKILL,
            threshold: 4,
            thresholdType: 'skill_level',
            stackable: false,
            skillId: 'gunnery',
          },
        }),
      ];

      const result = checkSkillAwards(entry, pilot, awards);

      expect(result).toHaveLength(1);
    });

    it('does not grant gunnery award when gunnery > threshold', () => {
      const entry = makeEntry();
      const pilot = makePilot({ skills: { gunnery: 5, piloting: 5 } });
      const awards = [
        createMockAward(AutoAwardCategory.SKILL, 4, 'skill_level', {
          autoGrantCriteria: {
            category: AutoAwardCategory.SKILL,
            threshold: 4,
            thresholdType: 'skill_level',
            stackable: false,
            skillId: 'gunnery',
          },
        }),
      ];

      const result = checkSkillAwards(entry, pilot, awards);

      expect(result).toHaveLength(0);
    });

    it('grants piloting award when piloting <= threshold', () => {
      const entry = makeEntry();
      const pilot = makePilot({ skills: { gunnery: 4, piloting: 3 } });
      const awards = [
        createMockAward(AutoAwardCategory.SKILL, 4, 'skill_level', {
          autoGrantCriteria: {
            category: AutoAwardCategory.SKILL,
            threshold: 4,
            thresholdType: 'skill_level',
            stackable: false,
            skillId: 'piloting',
          },
        }),
      ];

      const result = checkSkillAwards(entry, pilot, awards);

      expect(result).toHaveLength(1);
    });

    it('grants generic skill award when best skill <= threshold', () => {
      const entry = makeEntry();
      const pilot = makePilot({ skills: { gunnery: 3, piloting: 5 } });
      const awards = [
        createMockAward(AutoAwardCategory.SKILL, 4, 'skill_level'),
      ];

      const result = checkSkillAwards(entry, pilot, awards);

      expect(result).toHaveLength(1);
    });

    it('does not grant generic skill award when best skill > threshold', () => {
      const entry = makeEntry();
      const pilot = makePilot({ skills: { gunnery: 5, piloting: 6 } });
      const awards = [
        createMockAward(AutoAwardCategory.SKILL, 4, 'skill_level'),
      ];

      const result = checkSkillAwards(entry, pilot, awards);

      expect(result).toHaveLength(0);
    });

    it('returns empty when pilot is null (NPC SKIP)', () => {
      const entry = makeEntry();
      const awards = [
        createMockAward(AutoAwardCategory.SKILL, 8, 'skill_level'),
      ];

      expect(checkSkillAwards(entry, null, awards)).toHaveLength(0);
    });
  });

  describe('checkRankAwards', () => {
    it('does not grant award in inclusive mode when rankIndex < threshold', () => {
      const entry = makeEntry({ rankIndex: 2 });
      const pilot = makePilot();
      const awards = [
        createMockAward(AutoAwardCategory.RANK, 3, 'rank_level', {
          autoGrantCriteria: {
            category: AutoAwardCategory.RANK,
            threshold: 3,
            thresholdType: 'rank_level',
            stackable: false,
            rankMode: 'inclusive',
          },
        }),
      ];

      const result = checkRankAwards(entry, pilot, awards);

      expect(result).toHaveLength(0);
    });

    it('grants award in exclusive mode only when rankIndex > threshold', () => {
      const entry = makeEntry({ rankIndex: 4 });
      const pilot = makePilot();
      const awards = [
        createMockAward(AutoAwardCategory.RANK, 3, 'rank_level', {
          autoGrantCriteria: {
            category: AutoAwardCategory.RANK,
            threshold: 3,
            thresholdType: 'rank_level',
            stackable: false,
            rankMode: 'exclusive',
          },
        }),
      ];

      const result = checkRankAwards(entry, pilot, awards);

      expect(result).toHaveLength(1);
    });

    it('does not grant award in exclusive mode when rankIndex <= threshold', () => {
      const entry = makeEntry({ rankIndex: 3 });
      const pilot = makePilot();
      const awards = [
        createMockAward(AutoAwardCategory.RANK, 3, 'rank_level', {
          autoGrantCriteria: {
            category: AutoAwardCategory.RANK,
            threshold: 3,
            thresholdType: 'rank_level',
            stackable: false,
            rankMode: 'exclusive',
          },
        }),
      ];

      const result = checkRankAwards(entry, pilot, awards);

      expect(result).toHaveLength(0);
    });

    it('grants award in promotion mode only on exact match', () => {
      const entry = makeEntry({ rankIndex: 3 });
      const pilot = makePilot();
      const awards = [
        createMockAward(AutoAwardCategory.RANK, 3, 'rank_level', {
          autoGrantCriteria: {
            category: AutoAwardCategory.RANK,
            threshold: 3,
            thresholdType: 'rank_level',
            stackable: false,
            rankMode: 'promotion',
          },
        }),
      ];

      const result = checkRankAwards(entry, pilot, awards);

      expect(result).toHaveLength(1);
    });

    it('does not grant award in promotion mode when rankIndex != threshold', () => {
      const entry = makeEntry({ rankIndex: 4 });
      const pilot = makePilot();
      const awards = [
        createMockAward(AutoAwardCategory.RANK, 3, 'rank_level', {
          autoGrantCriteria: {
            category: AutoAwardCategory.RANK,
            threshold: 3,
            thresholdType: 'rank_level',
            stackable: false,
            rankMode: 'promotion',
          },
        }),
      ];

      const result = checkRankAwards(entry, pilot, awards);

      expect(result).toHaveLength(0);
    });

    it('defaults to inclusive mode when rankMode not specified', () => {
      const entry = makeEntry({ rankIndex: 3 });
      const pilot = makePilot();
      const awards = [
        createMockAward(AutoAwardCategory.RANK, 3, 'rank_level', {
          autoGrantCriteria: {
            category: AutoAwardCategory.RANK,
            threshold: 3,
            thresholdType: 'rank_level',
            stackable: false,
          },
        }),
      ];

      const result = checkRankAwards(entry, pilot, awards);

      expect(result).toHaveLength(1);
    });

    it('returns empty when pilot is null (NPC SKIP)', () => {
      const entry = makeEntry({ rankIndex: 99 });
      const awards = [createMockAward(AutoAwardCategory.RANK, 1, 'rank_level')];

      expect(checkRankAwards(entry, null, awards)).toHaveLength(0);
    });
  });

  describe('checkInjuryAwards', () => {
    it('grants multiple injury awards at different thresholds', () => {
      const entry = makeEntry({
        injuries: [
          {
            id: 'inj-1',
            type: 'Broken Arm',
            location: 'Left Arm',
            severity: 2,
            daysToHeal: 14,
            permanent: false,
            acquired: new Date(),
          },
          {
            id: 'inj-2',
            type: 'Burn',
            location: 'Torso',
            severity: 1,
            daysToHeal: 7,
            permanent: false,
            acquired: new Date(),
          },
          {
            id: 'inj-3',
            type: 'Concussion',
            location: 'Head',
            severity: 1,
            daysToHeal: 10,
            permanent: false,
            acquired: new Date(),
          },
        ],
      });
      const pilot = makePilot();
      const awards = [
        createMockAward(AutoAwardCategory.INJURY, 1, 'injuries'),
        createMockAward(AutoAwardCategory.INJURY, 2, 'injuries'),
        createMockAward(AutoAwardCategory.INJURY, 4, 'injuries'),
      ];

      const result = checkInjuryAwards(entry, pilot, awards);

      expect(result).toHaveLength(2);
    });

    it('treats undefined injuries as empty array', () => {
      const entry = makeEntry({ injuries: undefined });
      const pilot = makePilot();
      const awards = [createMockAward(AutoAwardCategory.INJURY, 1, 'injuries')];

      const result = checkInjuryAwards(entry, pilot, awards);

      expect(result).toHaveLength(0);
    });

    it('returns empty when pilot is null (NPC SKIP)', () => {
      const entry = makeEntry({
        injuries: [
          {
            id: 'inj-1',
            type: 'Burn',
            location: 'Torso',
            severity: 1,
            daysToHeal: 7,
            permanent: false,
            acquired: new Date(),
          },
        ],
      });
      const awards = [createMockAward(AutoAwardCategory.INJURY, 1, 'injuries')];

      expect(checkInjuryAwards(entry, null, awards)).toHaveLength(0);
    });
  });

  describe('checkAwardsForCategory dispatcher', () => {
    it('gives nothing for a category a saved config names but no longer exists', () => {
      expect(
        checkAwardsForCategory(
          'training' as AutoAwardCategory,
          makeEntry(),
          makePilot(),
          [createMockAward(AutoAwardCategory.KILL, 1, 'kills')],
          { currentDate: '3025-01-01', battles: [] },
        ),
      ).toEqual([]);
    });
  });

  describe('award filtering', () => {
    it('ignores awards without autoGrantCriteria', () => {
      const entry = makeEntry({ campaignKills: 10 });
      const pilot = makePilot();
      const awards = [
        {
          id: 'award-no-criteria',
          name: 'Test Award',
          description: 'Test',
          category: AwardCategory.Combat,
          rarity: AwardRarity.Common,
          icon: 'test',
          criteria: {
            type: CriteriaType.TotalKills,
            threshold: 5,
            description: 'Test',
          },
          repeatable: false,
          sortOrder: 0,
        } as IAward,
      ];

      const result = checkKillAwards(entry, pilot, awards);

      expect(result).toHaveLength(0);
    });
  });
});
