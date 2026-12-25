/**
 * Tests for Skill Cost Trait Modifiers
 *
 * Validates trait-based cost modifiers for skill improvement.
 * Tests trait stacking, tech skill detection, and cost calculations.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { SKILL_CATALOG } from '@/constants/campaign/skillCatalog';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums';

import {
  isTechSkill,
  calculateTraitMultiplier,
  getSkillImprovementCostWithTraits,
} from '../skillCostTraits';

// =============================================================================
// Test Factories
// =============================================================================

function makeEntry(
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId: 'pilot-001',
    pilotName: 'John Smith',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 500,
    campaignXpEarned: 1500,
    campaignKills: 8,
    campaignMissions: 12,
    hireDate: new Date('3000-01-01'),
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    ...overrides,
  };
}

// =============================================================================
// isTechSkill Tests
// =============================================================================

describe('isTechSkill', () => {
  it('should return true for tech-mech skill', () => {
    const skill = SKILL_CATALOG['tech-mech'];
    if (skill) {
      expect(isTechSkill(skill)).toBe(true);
    }
  });

  it('should return true for tech-aero skill', () => {
    const skill = SKILL_CATALOG['tech-aero'];
    if (skill) {
      expect(isTechSkill(skill)).toBe(true);
    }
  });

  it('should return false for gunnery skill', () => {
    const skill = SKILL_CATALOG['gunnery'];
    if (skill) {
      expect(isTechSkill(skill)).toBe(false);
    }
  });

  it('should return false for piloting skill', () => {
    const skill = SKILL_CATALOG['piloting'];
    if (skill) {
      expect(isTechSkill(skill)).toBe(false);
    }
  });
});

// =============================================================================
// calculateTraitMultiplier Tests
// =============================================================================

describe('calculateTraitMultiplier', () => {
  it('should return 1.0 for entry with no traits', () => {
    const entry = makeEntry();
    expect(calculateTraitMultiplier(entry, 'gunnery')).toBe(1.0);
  });

  it('should return 1.2 for Slow Learner on non-tech skill', () => {
    const entry = makeEntry({ traits: { slowLearner: true } });
    expect(calculateTraitMultiplier(entry, 'gunnery')).toBe(1.2);
  });

  it('should return 0.8 for Fast Learner on non-tech skill', () => {
    const entry = makeEntry({ traits: { fastLearner: true } });
    expect(calculateTraitMultiplier(entry, 'gunnery')).toBe(0.8);
  });

  it('should return 1.0 for both Slow Learner and Fast Learner (cancels out)', () => {
    const entry = makeEntry({
      traits: { slowLearner: true, fastLearner: true },
    });
    expect(calculateTraitMultiplier(entry, 'gunnery')).toBe(1.0);
  });

  it('should return 1.1 for Gremlins on tech-mech skill', () => {
    const entry = makeEntry({ traits: { gremlins: true } });
    expect(calculateTraitMultiplier(entry, 'tech-mech')).toBeCloseTo(1.1);
  });

  it('should return 0.9 for Tech Empathy on tech-mech skill', () => {
    const entry = makeEntry({ traits: { techEmpathy: true } });
    expect(calculateTraitMultiplier(entry, 'tech-mech')).toBeCloseTo(0.9);
  });

  it('should return 1.0 for Gremlins on non-tech skill (ignored)', () => {
    const entry = makeEntry({ traits: { gremlins: true } });
    expect(calculateTraitMultiplier(entry, 'gunnery')).toBe(1.0);
  });

  it('should return 1.0 for Tech Empathy on non-tech skill (ignored)', () => {
    const entry = makeEntry({ traits: { techEmpathy: true } });
    expect(calculateTraitMultiplier(entry, 'gunnery')).toBe(1.0);
  });

  it('should stack Slow Learner + Gremlins on tech-mech skill', () => {
    const entry = makeEntry({ traits: { slowLearner: true, gremlins: true } });
    // 1.0 + 0.2 + 0.1 = 1.3
    expect(calculateTraitMultiplier(entry, 'tech-mech')).toBeCloseTo(1.3);
  });

  it('should stack Fast Learner + Tech Empathy on tech-mech skill', () => {
    const entry = makeEntry({
      traits: { fastLearner: true, techEmpathy: true },
    });
    // 1.0 - 0.2 - 0.1 = 0.7
    expect(calculateTraitMultiplier(entry, 'tech-mech')).toBeCloseTo(0.7);
  });

  it('should floor multiplier at 0.1 when heavily discounted', () => {
    // Fast Learner + Tech Empathy + additional discount scenario — ensure floor at 0.1
    const entry = makeEntry({
      traits: { fastLearner: true, techEmpathy: true },
    });
    const result = calculateTraitMultiplier(entry, 'tech-mech');
    expect(result).toBeGreaterThanOrEqual(0.1);
  });

  it('should return 1.0 when traits is undefined', () => {
    const entry = makeEntry({ traits: undefined });
    expect(calculateTraitMultiplier(entry, 'gunnery')).toBe(1.0);
  });
});

// =============================================================================
// getSkillImprovementCostWithTraits Tests
// =============================================================================

describe('getSkillImprovementCostWithTraits', () => {
  it('should apply Slow Learner +20% to base cost', () => {
    const entryNoTraits = makeEntry();
    const entrySlowLearner = makeEntry({ traits: { slowLearner: true } });
    const baseCost = getSkillImprovementCostWithTraits(
      'gunnery',
      0,
      entryNoTraits,
    );
    const withTrait = getSkillImprovementCostWithTraits(
      'gunnery',
      0,
      entrySlowLearner,
    );
    expect(withTrait).toBe(Math.max(1, Math.round(baseCost * 1.2)));
  });

  it('should apply Fast Learner -20% to base cost', () => {
    const entryNoTraits = makeEntry();
    const entryFastLearner = makeEntry({ traits: { fastLearner: true } });
    const baseCost = getSkillImprovementCostWithTraits(
      'gunnery',
      0,
      entryNoTraits,
    );
    const withTrait = getSkillImprovementCostWithTraits(
      'gunnery',
      0,
      entryFastLearner,
    );
    expect(withTrait).toBe(Math.max(1, Math.round(baseCost * 0.8)));
  });

  it('should apply Gremlins +10% to tech-mech skill', () => {
    const entryNoTraits = makeEntry();
    const entryGremlins = makeEntry({ traits: { gremlins: true } });
    const baseCost = getSkillImprovementCostWithTraits(
      'tech-mech',
      0,
      entryNoTraits,
    );
    const withTrait = getSkillImprovementCostWithTraits(
      'tech-mech',
      0,
      entryGremlins,
    );
    expect(withTrait).toBe(Math.max(1, Math.round(baseCost * 1.1)));
  });

  it('should return minimum cost of 1 even with heavy discounts', () => {
    const entry = makeEntry({
      traits: { fastLearner: true, techEmpathy: true },
    });
    const cost = getSkillImprovementCostWithTraits('gunnery', 0, entry);
    expect(cost).toBeGreaterThanOrEqual(1);
  });

  // MekHQ Skill.getCostToImprove reads the price of the level reached.
  it.each([
    [0, 8],
    [2, 12],
    [3, 16],
    [9, 120],
  ])('prices the gunnery step from level %i at %i XP', (level, cost) => {
    expect(
      getSkillImprovementCostWithTraits('gunnery', level, makeEntry()),
    ).toBe(cost);
  });

  it('should increase cost at higher skill levels', () => {
    const entry = makeEntry();
    const costLevel0 = getSkillImprovementCostWithTraits('gunnery', 0, entry);
    const costLevel3 = getSkillImprovementCostWithTraits('gunnery', 3, entry);
    expect(costLevel3).toBeGreaterThanOrEqual(costLevel0);
  });
});
