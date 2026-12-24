import type { UnitFamily } from '@/types/unit/UnitIndex';

import {
  RulesLevel,
  ALL_RULES_LEVELS,
  RULES_LEVEL_TAGS,
} from '@/types/enums/RulesLevel';
import { WeightClass } from '@/types/enums/WeightClass';
import { UNIT_TECH_LABELS } from '@/utils/unit/unitTechLabel';

export const UNIT_FAMILY_LABELS: Record<UnitFamily, string> = {
  battlemechs: 'BattleMechs',
  vehicles: 'Vehicles',
  aerospace: 'Aerospace',
  capital: 'Capital Ships',
  battlearmor: 'Battle Armor',
  infantry: 'Infantry',
  protomechs: 'ProtoMechs',
  gunemplacements: 'Gun Emplacements',
  buildings: 'Buildings',
  handheld: 'Handheld Weapons',
};

export const ITEMS_PER_PAGE = 50;

export const WEIGHT_CLASS_ORDER: Record<string, number> = {
  [WeightClass.ULTRALIGHT]: 0,
  [WeightClass.LIGHT]: 1,
  [WeightClass.MEDIUM]: 2,
  [WeightClass.HEAVY]: 3,
  [WeightClass.ASSAULT]: 4,
  [WeightClass.SUPERHEAVY]: 5,
  [WeightClass.SMALL_CRAFT]: 6,
  [WeightClass.SMALL_DROPSHIP]: 7,
  [WeightClass.MEDIUM_DROPSHIP]: 8,
  [WeightClass.LARGE_DROPSHIP]: 9,
  [WeightClass.SMALL_CAPITAL]: 10,
  [WeightClass.LARGE_CAPITAL]: 11,
  [WeightClass.SMALL_SUPPORT]: 12,
  [WeightClass.MEDIUM_SUPPORT]: 13,
  [WeightClass.LARGE_SUPPORT]: 14,
};

/** Short table labels, keyed by level (decode a stored value with parseRulesLevel). */
export const RULES_LEVEL_LABELS: Partial<Record<RulesLevel, string>> = {
  [RulesLevel.INTRODUCTORY]: 'Intro',
  [RulesLevel.STANDARD]: 'Std',
  [RulesLevel.ADVANCED]: 'Adv',
  [RulesLevel.EXPERIMENTAL]: 'Exp',
};

export const TECH_BASE_OPTIONS = [
  { value: '', label: 'All Tech' },
  ...UNIT_TECH_LABELS.map((label) => ({ value: label, label })),
];

export const WEIGHT_CLASS_OPTIONS = [
  { value: '', label: 'All Classes' },
  ...Object.values(WeightClass).map((wc) => ({ value: wc, label: wc })),
];

export const RULES_LEVEL_OPTIONS = [
  { value: '', label: 'All Levels' },
  // The index stores the contract tag, so the tag is the filter value.
  ...ALL_RULES_LEVELS.map((rl) => ({
    value: RULES_LEVEL_TAGS[rl],
    label: rl,
  })),
];
