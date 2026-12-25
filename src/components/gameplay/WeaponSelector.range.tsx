import React from 'react';

import type { RangeBracket } from '@/types/gameplay';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import {
  getMinimumRangePenalty,
  weaponRangeProfile,
} from '@/utils/gameplay/range';

interface RangeBadgeProps {
  label: string;
  range: number;
  /**
   * Per `add-attack-phase-ui` task 4.2: when `true`, the badge gets a
   * high-contrast highlight so the player can spot the live range
   * bracket without reading each value.
   */
  active?: boolean;
}

function RangeBadge({
  label,
  range,
  active = false,
}: RangeBadgeProps): React.ReactElement {
  const base = 'rounded px-1.5 py-0.5 text-xs transition-colors border';
  const tone = active
    ? 'bg-blue-600 text-white border-blue-700 font-semibold shadow-sm'
    : 'text-text-theme-muted bg-surface-base border-transparent';
  return (
    <span
      className={`${base} ${tone}`}
      data-testid={`range-badge-${label.toLowerCase()}`}
      data-active={active}
      aria-pressed={active}
    >
      {label}:{range}
    </span>
  );
}

/** The badge letter of a range bracket; null when no badge is live. */
function bracketLabel(
  rangeBracket: RangeBracket,
): 'S' | 'M' | 'L' | 'E' | null {
  if (rangeBracket === 'short') return 'S';
  if (rangeBracket === 'medium') return 'M';
  if (rangeBracket === 'long') return 'L';
  if (rangeBracket === 'extreme') return 'E';
  return null;
}

function minimumRangePenaltyForWeapon(range: number, weapon: IWeapon): number {
  return getMinimumRangePenalty(range, weaponRangeProfile(weapon));
}

export { RangeBadge, bracketLabel, minimumRangePenaltyForWeapon };
