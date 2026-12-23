import { BiomeType, OpForSkillLevel } from '@/types/scenario';
import { Era } from '@/types/temporal/Era';

export interface GeneratorConfig {
  faction: string;
  era: Era;
  biome: BiomeType | '';
  difficulty: number;
  skillLevel: OpForSkillLevel;
}

export const ERA_OPTIONS = [
  {
    value: Era.LATE_SUCCESSION_WARS,
    label: 'Late Succession Wars (2901-3019)',
  },
  { value: Era.RENAISSANCE, label: 'Renaissance (3020-3049)' },
  { value: Era.CLAN_INVASION, label: 'Clan Invasion (3050-3061)' },
  { value: Era.CIVIL_WAR, label: 'Civil War (3062-3067)' },
  { value: Era.JIHAD, label: 'Jihad (3068-3081)' },
  { value: Era.DARK_AGE, label: 'Dark Age (3082-3150)' },
  { value: Era.IL_CLAN, label: 'ilClan (3151+)' },
];

export const BIOME_OPTIONS = [
  { value: '', label: 'Random' },
  { value: BiomeType.Plains, label: 'Plains' },
  { value: BiomeType.Forest, label: 'Forest' },
  { value: BiomeType.Urban, label: 'Urban' },
  { value: BiomeType.Badlands, label: 'Badlands' },
  { value: BiomeType.Jungle, label: 'Jungle' },
  { value: BiomeType.Mountains, label: 'Mountains' },
];

export const DIFFICULTY_OPTIONS = [
  { value: '0.5', label: 'Easy (50% BV)' },
  { value: '0.75', label: 'Normal-Easy (75% BV)' },
  { value: '1.0', label: 'Normal (100% BV)' },
  { value: '1.25', label: 'Hard (125% BV)' },
  { value: '1.5', label: 'Very Hard (150% BV)' },
  { value: '2.0', label: 'Extreme (200% BV)' },
];

export const SKILL_LEVEL_OPTIONS = [
  { value: OpForSkillLevel.Green, label: 'Green (5/6)' },
  { value: OpForSkillLevel.Regular, label: 'Regular (4/5)' },
  { value: OpForSkillLevel.Veteran, label: 'Veteran (3/4)' },
  { value: OpForSkillLevel.Elite, label: 'Elite (2/3)' },
  { value: OpForSkillLevel.Legendary, label: 'Legendary (1/2)' },
  { value: OpForSkillLevel.Mixed, label: 'Mixed (Varied)' },
];
