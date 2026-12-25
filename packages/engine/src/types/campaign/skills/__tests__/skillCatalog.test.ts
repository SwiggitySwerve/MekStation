import { SKILL_CATALOG } from '@/constants/campaign/skillCatalog';

const EXPECTED_SKILLS_BY_CATEGORY = {
  combat: [
    'gunnery',
    'piloting',
    'gunnery-aerospace',
    'piloting-aerospace',
    'gunnery-vehicle',
    'driving',
    'gunnery-ba',
    'anti-mek',
    'small-arms',
    'artillery',
    'tactics',
  ],
  technical: [
    'tech-mech',
    'tech-aero',
    'tech-mechanic',
    'tech-ba',
    'tech-vessel',
    'astech',
    'tech-general',
  ],
  medical: ['medicine', 'medtech', 'veterinary'],
  administrative: [
    'administration',
    'negotiation',
    'leadership',
    'strategy',
    'communications',
  ],
  physical: [
    'melee',
    'stealth',
    'survival',
    'tracking',
    'demolitions',
    'zero-g',
  ],
  knowledge: [
    'computers',
    'navigation',
    'sensor-operations',
    'protocol',
    'interest',
    'language',
    'training',
    'scrounge',
  ],
} as const;

const EXPECTED_CATEGORIES = Object.keys(EXPECTED_SKILLS_BY_CATEGORY) as Array<
  keyof typeof EXPECTED_SKILLS_BY_CATEGORY
>;

const EXPECTED_CATEGORY_COUNTS = EXPECTED_CATEGORIES.map(
  (category) =>
    [category, EXPECTED_SKILLS_BY_CATEGORY[category].length] as const,
);

const EXPECTED_SKILL_CATEGORY_BY_ID = new Map<
  string,
  keyof typeof EXPECTED_SKILLS_BY_CATEGORY
>(
  EXPECTED_CATEGORIES.flatMap((category) =>
    EXPECTED_SKILLS_BY_CATEGORY[category].map(
      (skillId) => [skillId, category] as const,
    ),
  ),
);

describe('SKILL_CATALOG Structure', () => {
  it('should have 40+ skill types (40 defined, room for expansion)', () => {
    const skillCount = Object.keys(SKILL_CATALOG).length;
    expect(skillCount).toBeGreaterThanOrEqual(40);
  });

  it('should have exactly 40 skills', () => {
    const skillCount = Object.keys(SKILL_CATALOG).length;
    expect(skillCount).toBe(40);
  });

  it.each(EXPECTED_CATEGORIES)(
    'should have all required %s skills',
    (category) => {
      for (const skillId of EXPECTED_SKILLS_BY_CATEGORY[category]) {
        expect(SKILL_CATALOG[skillId]).toBeDefined();
      }
    },
  );
});

describe('Skill Type Validation', () => {
  it('should have valid costs array for every skill', () => {
    for (const [_skillId, skillType] of Object.entries(SKILL_CATALOG)) {
      expect(skillType.costs).toBeDefined();
      expect(Array.isArray(skillType.costs)).toBe(true);
      expect(skillType.costs).toHaveLength(11);
      expect(skillType.costs[0]).toBe(0);
    }
  });

  it('should have valid linkedAttribute for every skill', () => {
    const validAttributes = [
      'STR',
      'BOD',
      'REF',
      'DEX',
      'INT',
      'WIL',
      'CHA',
      'Edge',
    ];

    for (const [_skillId, skillType] of Object.entries(SKILL_CATALOG)) {
      expect(validAttributes).toContain(skillType.linkedAttribute);
    }
  });

  it('should have targetNumber of 7 for all skills', () => {
    for (const [_skillId, skillType] of Object.entries(SKILL_CATALOG)) {
      expect(skillType.targetNumber).toBe(7);
    }
  });

  it('should have non-empty name and description for every skill', () => {
    for (const [_skillId, skillType] of Object.entries(SKILL_CATALOG)) {
      expect(skillType.name).toBeDefined();
      expect(skillType.name.length).toBeGreaterThan(0);
      expect(skillType.description).toBeDefined();
      expect(skillType.description.length).toBeGreaterThan(0);
    }
  });

  it('should have matching id field for every skill', () => {
    for (const [skillId, skillType] of Object.entries(SKILL_CATALOG)) {
      expect(skillType.id).toBe(skillId);
    }
  });
});

describe('Cost Progression Patterns', () => {
  it('should have standard cost progression for standard combat skills', () => {
    const standardCombatSkills = ['gunnery', 'piloting'];
    const expectedCosts = [0, 8, 8, 12, 16, 24, 32, 48, 64, 80, 120];

    for (const skillId of standardCombatSkills) {
      expect(SKILL_CATALOG[skillId]?.costs).toEqual(expectedCosts);
    }
  });

  it('should have reduced cost progression for minor skills', () => {
    const minorSkills = ['small-arms', 'melee', 'stealth', 'survival'];
    const expectedCosts = [0, 4, 4, 8, 12, 16, 20, 28, 36, 44, 60];

    for (const skillId of minorSkills) {
      expect(SKILL_CATALOG[skillId]?.costs).toEqual(expectedCosts);
    }
  });

  it('should have minimal cost progression for knowledge skills', () => {
    const knowledgeSkills = ['interest', 'language'];
    const expectedCosts = [0, 2, 4, 6, 8, 10, 14, 18, 24, 32, 40];

    for (const skillId of knowledgeSkills) {
      expect(SKILL_CATALOG[skillId]?.costs).toEqual(expectedCosts);
    }
  });
});
