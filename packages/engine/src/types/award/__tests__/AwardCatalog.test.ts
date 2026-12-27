/**
 * Award Catalog Tests
 *
 * Validates the award catalog structure, counts, and auto-grant criteria.
 */

import { AutoAwardCategory } from '../../campaign/awards/autoAwardTypes';
import { AWARD_CATALOG, getAutoGrantableAwards } from '../AwardCatalog';

describe('AwardCatalog', () => {
  describe('Catalog Structure', () => {
    it('should preserve the existing awards', () => {
      const existingAwardIds = [
        // Combat Awards (11)
        'first-blood',
        'warrior',
        'ace',
        'double-ace',
        'triple-ace',
        'legend',
        'marksman',
        'sharpshooter',
        'one-man-army',
        'devastator',
        'annihilator',
        // Survival Awards (6)
        'survivor',
        'veteran',
        'iron-will',
        'immortal',
        'phoenix',
        'lucky-star',
        // Campaign Awards (6)
        'campaign-initiate',
        'campaign-veteran',
        'campaign-elite',
        'campaign-victor',
        'campaign-master',
        'flawless-campaign',
        // Service Awards (5)
        'recruit',
        'regular',
        'seasoned',
        'centurion',
        'grand-master',
        // Special Awards (5)
        'against-all-odds',
        'david-vs-goliath',
        'last-mech-standing',
        'mercy',
        'no-quarter',
      ];

      expect(AWARD_CATALOG.map((a) => a.id)).toEqual(
        expect.arrayContaining(existingAwardIds),
      );
    });

    it('should have no duplicate award IDs', () => {
      const ids = AWARD_CATALOG.map((a) => a.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(AWARD_CATALOG.length);
    });
  });

  describe('Auto-Grant Criteria', () => {
    const { KILL, SCENARIO, TIME, INJURY, RANK, SKILL } = AutoAwardCategory;
    const countIn = (category: AutoAwardCategory): number =>
      AWARD_CATALOG.filter((a) => a.autoGrantCriteria?.category === category)
        .length;

    it('should have the expected number of awards in each category', () => {
      expect(countIn(KILL)).toBeGreaterThanOrEqual(10); // 6 existing + 4 new
      expect(countIn(SCENARIO)).toBeGreaterThanOrEqual(6); // 3 existing + 3 new
      expect(countIn(TIME)).toBe(6);
      expect(countIn(INJURY)).toBe(4);
      expect(countIn(RANK)).toBe(3);
      expect(countIn(SKILL)).toBe(6);
    });

    it.each([
      ['destroyer', KILL, 50, {}],
      ['centurion-kills', KILL, 100, {}],
      ['warlord', KILL, 250, {}],
      ['extinction-event', KILL, 500, {}],
      ['mission-runner', SCENARIO, 5, {}],
      ['campaign-legend', SCENARIO, 50, {}],
      ['centurion-missions', SCENARIO, 100, {}],
      ['one-year-service', TIME, 1, { thresholdType: 'years' }],
      ['two-year-service', TIME, 2, {}],
      ['five-year-service', TIME, 5, {}],
      ['ten-year-service', TIME, 10, {}],
      ['twenty-year-service', TIME, 20, {}],
      ['thirty-year-service', TIME, 30, {}],
      ['purple-heart', INJURY, 1, {}],
      ['battle-scarred', INJURY, 3, {}],
      ['iron-constitution', INJURY, 5, {}],
      ['unkillable', INJURY, 10, {}],
      ['officer-commission', RANK, 3, { rankMode: 'inclusive' }],
      ['senior-officer', RANK, 6, {}],
      ['command-rank', RANK, 9, {}],
      ['expert-marksman', SKILL, 3, { skillId: 'gunnery' }],
      ['master-marksman', SKILL, 2, { skillId: 'gunnery' }],
      ['elite-marksman', SKILL, 0, { skillId: 'gunnery' }],
      ['expert-pilot', SKILL, 3, { skillId: 'piloting' }],
      ['master-pilot', SKILL, 2, { skillId: 'piloting' }],
      ['elite-pilot', SKILL, 0, { skillId: 'piloting' }],
      ['first-blood', KILL, 1, {}],
      ['warrior', KILL, 3, {}],
      ['ace', KILL, 5, {}],
      ['double-ace', KILL, 10, {}],
      ['triple-ace', KILL, 15, {}],
      ['legend', KILL, 25, {}],
      ['campaign-initiate', SCENARIO, 1, {}],
      ['campaign-veteran', SCENARIO, 10, {}],
      ['campaign-elite', SCENARIO, 25, {}],
    ])('%s is a %s award at %d', (id, category, threshold, extra) => {
      const award = AWARD_CATALOG.find((a) => a.id === id);
      expect(award?.autoGrantCriteria).toMatchObject({
        category,
        threshold,
        ...extra,
      });
    });
  });

  describe('getAutoGrantableAwards()', () => {
    it('should include all 26 new awards', () => {
      const autoGrantable = getAutoGrantableAwards();
      const newAwardIds = [
        // Kill awards
        'destroyer',
        'centurion-kills',
        'warlord',
        'extinction-event',
        // Scenario awards
        'mission-runner',
        'campaign-legend',
        'centurion-missions',
        // Time awards
        'one-year-service',
        'two-year-service',
        'five-year-service',
        'ten-year-service',
        'twenty-year-service',
        'thirty-year-service',
        // Injury awards
        'purple-heart',
        'battle-scarred',
        'iron-constitution',
        'unkillable',
        // Rank awards
        'officer-commission',
        'senior-officer',
        'command-rank',
        // Skill awards
        'expert-marksman',
        'master-marksman',
        'elite-marksman',
        'expert-pilot',
        'master-pilot',
        'elite-pilot',
      ];

      expect(newAwardIds.length).toBe(26);
      for (const id of newAwardIds) {
        const award = autoGrantable.find((a) => a.id === id);
        expect(award).toBeDefined();
      }
    });
  });
});
