/**
 * Award Icon Components
 *
 * SVG icon components for awards. Uses inline SVGs to avoid
 * adding external dependencies.
 */

import React from 'react';

import { AwardRarity } from '@/types/award/AwardInterfaces';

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
  AwardIcon,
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

  // Campaign Awards
  'award-campaign-victor': TrophyIcon,
  'award-campaign-veteran': MedalIcon,

  // Service Awards
  'award-centurion': TrophyIcon,

  // Special Awards
  'award-against-all-odds': GemIcon,
  'award-last-standing': ShieldIcon,

  // Default
  default: AwardIcon,
};

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Get the icon component for an award.
 *
 * @param iconId The award's icon identifier
 * @returns The corresponding icon component
 */
export function getAwardIcon(iconId: string): IconComponent {
  return AWARD_ICON_MAP[iconId] || AWARD_ICON_MAP['default'];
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
