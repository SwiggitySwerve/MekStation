import React from 'react';

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { AppIcon } from '@/components/ui/AppIcon';
import { type Area, areaIcon } from '@/components/ui/AreaTile';
import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

import type { NavItemConfig } from './TopBarMenu';

export interface GameplayHubItem extends NavItemConfig {
  readonly description: string;
  readonly area: Area;
}

export const guidedBattleLink = {
  href: '/gameplay/demo',
  label: 'Guided Battle',
} as const;

export function getGameplayNavItems(): GameplayHubItem[] {
  const items: Omit<GameplayHubItem, 'icon'>[] = [
    {
      href: '/gameplay/quick',
      area: 'quick',
      label: 'Quick Game',
      description: 'Start a standalone auto-resolve or playable skirmish.',
    },
    {
      href: '/gameplay/sandbox',
      area: 'sandbox',
      label: 'Sandbox',
      description:
        'Try any units on any map, and restart as often as you like. Nothing is saved.',
    },
    {
      ...guidedBattleLink,
      area: 'guidedBattle',
      description:
        'Watch a scripted battle, step through attacks and inspect the damage.',
    },
    {
      href: '/gameplay/miniatures',
      area: 'miniatures',
      label: 'Miniature Workshop',
      description:
        'Rotate the proposed chassis models and compare them with today’s map pieces.',
    },
    {
      href: '/gameplay/pilots',
      area: 'pilots',
      label: 'Pilots',
      description: 'Manage pilot rosters, skills, and assignments.',
    },
    {
      href: '/gameplay/forces',
      area: 'forces',
      label: 'Forces',
      description: 'Organize lances, units, and campaign formations.',
    },
    {
      href: '/gameplay/campaigns',
      area: 'campaigns',
      label: 'Campaigns',
      description: 'Run persistent mercenary operations and contracts.',
    },
    {
      href: '/gameplay/encounters',
      area: 'encounters',
      label: 'Encounters',
      description: 'Build and launch authored combat encounters.',
    },
    {
      href: '/gameplay/games',
      area: 'games',
      label: 'Games',
      description: 'Resume active battles and review match history.',
    },
    {
      href: '/multiplayer',
      area: 'multiplayer',
      label: 'Multiplayer',
      badge: <ModeAvailabilityNotice mode="hosted" compact />,
      description:
        getModeNotice('hosted')?.sentence ??
        'Host or join networked battles with room codes.',
    },
  ];
  return items.map((item) => ({
    ...item,
    icon: <AppIcon name={areaIcon(item.area)} />,
  }));
}
