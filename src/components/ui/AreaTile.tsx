import React from 'react';

import { AppIcon, type AppIconName } from './AppIcon';

/**
 * The colour and sign of each area of the app: the one table for home, the
 * gameplay page and every other tile that stands for an area.
 */
const AREAS = {
  gameplay: ['#e11d48', 'gameplay'],
  compendium: ['#d97706', 'book'],
  units: ['#059669', 'mech'],
  customizer: ['#0891b2', 'customizer'],
  compare: ['#7c3aed', 'compare'],
  onboarding: ['#0284c7', 'help'],
  quick: ['#d97706', 'quick'],
  sandbox: ['#65a30d', 'terrain'],
  guidedBattle: ['#0d9488', 'play'],
  miniatures: ['#7c3aed', 'mech'],
  pilots: ['#0284c7', 'pilot'],
  forces: ['#059669', 'force'],
  campaigns: ['#ea580c', 'campaign'],
  encounters: ['#e11d48', 'encounter'],
  games: ['#0891b2', 'play'],
  spectate: ['#059669', 'eye'],
  multiplayer: ['#c026d3', 'players'],
} as const satisfies Record<string, readonly [string, AppIconName]>;

export type Area = keyof typeof AREAS;

/** The sign of an area by itself, for a menu. */
export const areaIcon = (area: Area): AppIconName => AREAS[area][1];

export function AreaTile({
  area,
  size = 'control',
  className = '',
}: {
  readonly area: Area;
  readonly size?: 'control' | 'feature';
  readonly className?: string;
}): React.ReactElement {
  const [colour, icon] = AREAS[area];
  return (
    <span
      data-area={area}
      className={`rounded-control inline-flex shrink-0 self-start ${size === 'feature' ? 'p-3' : 'p-2'} ${className}`}
      style={{
        backgroundColor: `color-mix(in srgb, ${colour} 25%, transparent)`,
        color: `color-mix(in srgb, ${colour} 60%, white)`,
      }}
    >
      <AppIcon name={icon} size={size} />
    </span>
  );
}
