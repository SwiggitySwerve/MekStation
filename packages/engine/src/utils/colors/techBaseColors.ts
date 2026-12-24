/**
 * Tech Base Color System
 *
 * Colors to distinguish Inner Sphere and Clan technology.
 * Per spec: TechBase is binary (INNER_SPHERE or CLAN only).
 * Mixed tech is a unit-level mode, not a component tech base value.
 */

import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';

/**
 * Tech base color definitions
 */
export interface TechBaseColorDefinition {
  readonly text: string;
  readonly bg: string;
  readonly border: string;
  readonly badge: string;
  readonly accent: string;
}

/**
 * Component tech base colors (binary: IS or Clan only)
 *
 * - Inner Sphere: blue (text-blue-400)
 * - Clan: green (text-green-400)
 */
export const TECH_BASE_COLORS: Record<TechBase, TechBaseColorDefinition> = {
  [TechBase.INNER_SPHERE]: {
    text: 'text-blue-400',
    bg: 'bg-blue-900/50',
    border: 'border-blue-700',
    badge: 'bg-blue-700 text-blue-100',
    accent: '#60a5fa', // blue-400
  },
  [TechBase.CLAN]: {
    text: 'text-green-400',
    bg: 'bg-green-900/50',
    border: 'border-green-700',
    badge: 'bg-green-700 text-green-100',
    accent: '#4ade80', // green-400
  },
};

/**
 * Default colors for unknown tech base
 */
const DEFAULT_TECH_COLORS: TechBaseColorDefinition = {
  text: 'text-slate-400',
  bg: 'bg-slate-900/50',
  border: 'border-slate-700',
  badge: 'bg-slate-700 text-slate-100',
  accent: '#94a3b8', // slate-400
};

/**
 * Get colors for a component tech base (binary: IS or Clan)
 */
export function getTechBaseColors(techBase: TechBase): TechBaseColorDefinition {
  return TECH_BASE_COLORS[techBase] || DEFAULT_TECH_COLORS;
}

/**
 * Get the badge class string for a tech base
 */
export function getTechBaseBadgeClass(techBase: TechBase): string {
  const colors = getTechBaseColors(techBase);
  return `${colors.badge} px-2 py-0.5 rounded text-xs font-medium`;
}

/**
 * Get short display name for tech base
 */
export function getTechBaseShortName(techBase: TechBase): string {
  switch (techBase) {
    case TechBase.INNER_SPHERE:
      return 'IS';
    case TechBase.CLAN:
      return 'Clan';
    default:
      return String(techBase);
  }
}

/**
 * What the shared TechBaseBadge shows for a unit-level tech base mode: a
 * mixed unit is marked mixed, and any mode other than Clan names IS.
 */
export function getTechBaseModeBadge(mode: TechBaseMode): {
  techBase: TechBase;
  isMixedTech?: true;
} {
  return {
    techBase:
      mode === TechBaseMode.CLAN ? TechBase.CLAN : TechBase.INNER_SPHERE,
    isMixedTech: mode === TechBaseMode.MIXED ? true : undefined,
  };
}
