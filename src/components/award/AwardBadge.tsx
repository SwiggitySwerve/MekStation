/**
 * AwardBadge Component
 * Single award display with icon, name, and rarity-based styling.
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  IAward,
  AwardRarity,
  getRarityColor,
  getRarityBackground,
} from '@/types/award';

import { getAwardIcon, getRarityStrokeWidth } from './awardIcons';
import { getRarityBorder, getRarityGlow } from './awardRarityStyles';

// =============================================================================
// Types
// =============================================================================

interface AwardBadgeProps {
  award: IAward;
  earned?: boolean;
  onClick?: (award: IAward) => void;
}

// =============================================================================
// Component
// =============================================================================

export function AwardBadge({
  award,
  earned = true,
  onClick,
}: AwardBadgeProps): React.ReactElement {
  const rarityColor = getRarityColor(award.rarity);
  const rarityBg = getRarityBackground(award.rarity);
  const rarityBorder = getRarityBorder(award.rarity);
  const rarityGlow = getRarityGlow(award.rarity);

  const isClickable = onClick !== undefined;
  const isLegendary = award.rarity === AwardRarity.Legendary;

  // Get icon component and stroke width based on rarity
  const IconComponent = getAwardIcon(award.icon);
  const strokeWidth = getRarityStrokeWidth(award.rarity);

  return (
    <div
      className={`flex flex-col items-center gap-2 ${isClickable ? 'group cursor-pointer' : ''} `}
      onClick={isClickable ? () => onClick(award) : undefined}
    >
      {/* Icon Circle */}
      <div
        className={`flex h-14 w-14 items-center justify-center rounded-full border-2 text-base font-bold tracking-wide uppercase transition-all duration-300 ${rarityBg} ${rarityBorder} ${earned ? rarityColor : 'text-text-theme-muted opacity-40'} ${earned && rarityGlow ? `shadow-lg ${rarityGlow}` : ''} ${isClickable ? 'group-hover:scale-110' : ''} ${isLegendary && earned ? 'ring-offset-surface-base ring-1 ring-amber-400/30 ring-offset-1' : ''} `}
      >
        {earned ? (
          <IconComponent size={28} strokeWidth={strokeWidth} />
        ) : (
          <AppIcon name="lock" size="control" className="opacity-50" />
        )}
      </div>

      {/* Award Name */}
      <span
        className={`text-center text-sm leading-tight font-medium ${earned ? 'text-text-theme-secondary' : 'text-text-theme-muted opacity-60'} ${isClickable ? 'group-hover:text-text-theme-primary transition-colors' : ''} `}
      >
        {earned ? award.name : '???'}
      </span>
    </div>
  );
}
