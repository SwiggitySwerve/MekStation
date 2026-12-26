/**
 * Award Icon Components
 *
 * SVG icon components for awards. Uses inline SVGs to avoid
 * adding external dependencies.
 */

import React from 'react';

import {
  AwardCategory,
  AwardRarity,
  type IAward,
} from '@/types/award/AwardInterfaces';

import type { IconProps } from './awardIcons.types';

import {
  SwordsIcon,
  TargetIcon,
  ShieldIcon,
  CrownIcon,
  StarIcon,
  TrophyIcon,
  MedalIcon,
  FlameIcon,
  SkullIcon,
  ZapIcon,
  HeartIcon,
  GemIcon,
} from './awardIconComponents';

// =============================================================================
// Types
// =============================================================================

type IconComponent = React.FC<IconProps>;

// =============================================================================
// Icon Mapping
// =============================================================================

const AWARD_ICON_MAP: Record<string, IconComponent> = {
  // Combat Awards
  'award-first-blood': SwordsIcon,
  'award-warrior': SwordsIcon,
  'award-ace': StarIcon,
  'award-double-ace': StarIcon,
  'award-triple-ace': CrownIcon,
  'award-legend': CrownIcon,
  'award-marksman': TargetIcon,
  'award-sharpshooter': TargetIcon,
  'award-one-man-army': SkullIcon,
  'award-devastator': FlameIcon,
  'award-annihilator': ZapIcon,

  // Survival Awards
  'award-survivor': ShieldIcon,
  'award-iron-will': ShieldIcon,
  'award-unkillable': HeartIcon,
  'award-phoenix': FlameIcon,
  'award-lucky-star': StarIcon,

  // Campaign Awards
  'award-campaign-victor': TrophyIcon,
  'award-campaign-veteran': MedalIcon,

  // Service Awards
  'award-centurion': TrophyIcon,

  // Special Awards
  'award-against-all-odds': GemIcon,
  'award-last-standing': ShieldIcon,
};

/** Shown by an award without an entry of its own above. */
const CATEGORY_ICONS: Record<AwardCategory, IconComponent> = {
  [AwardCategory.Combat]: SwordsIcon,
  [AwardCategory.Survival]: ShieldIcon,
  [AwardCategory.Campaign]: TrophyIcon,
  [AwardCategory.Service]: MedalIcon,
  [AwardCategory.Special]: GemIcon,
};

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * The icon of an award: its own, or else the one of its category.
 */
export function getAwardIcon(
  award: Pick<IAward, 'icon' | 'category'>,
): IconComponent {
  return AWARD_ICON_MAP[award.icon] ?? CATEGORY_ICONS[award.category];
}

/**
 * Get the icon stroke width based on award rarity.
 *
 * @param rarity The award rarity
 * @returns Stroke width value
 */
export function getRarityStrokeWidth(rarity: AwardRarity): number {
  switch (rarity) {
    case AwardRarity.Legendary:
      return 2.5;
    case AwardRarity.Rare:
      return 2;
    case AwardRarity.Uncommon:
      return 1.75;
    case AwardRarity.Common:
    default:
      return 1.5;
  }
}
