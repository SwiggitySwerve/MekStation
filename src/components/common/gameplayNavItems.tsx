import React from 'react';

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { AppIcon } from '@/components/ui/AppIcon';
import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

import type { NavItemConfig } from './TopBarMenu';

export interface GameplayHubItem extends NavItemConfig {
  readonly description: string;
}

export const guidedBattleLink = {
  href: '/gameplay/demo',
  label: 'Guided Battle',
  prefetch: false,
} as const;

export function getGameplayNavItems(): GameplayHubItem[] {
  return [
    {
      href: '/gameplay/quick',
      icon: <AppIcon name="impact" />,
      label: 'Quick Game',
      description: 'Start a standalone auto-resolve or playable skirmish.',
    },
    {
      ...guidedBattleLink,
      icon: <AppIcon name="play" />,
      description:
        'Watch a scripted battle, step through attacks and inspect the damage.',
    },
    {
      href: '/gameplay/miniatures',
      icon: <AppIcon name="mech" />,
      label: 'Miniature Workshop',
      description:
        'Rotate the proposed chassis models and compare them with today’s map pieces.',
      prefetch: false,
    },
    {
      href: '/gameplay/pilots',
      icon: <AppIcon name="pilot" />,
      label: 'Pilots',
      description: 'Manage pilot rosters, skills, and assignments.',
    },
    {
      href: '/gameplay/forces',
      icon: <AppIcon name="force" />,
      label: 'Forces',
      description: 'Organize lances, units, and campaign formations.',
    },
    {
      href: '/gameplay/campaigns',
      icon: <AppIcon name="campaign" />,
      label: 'Campaigns',
      description: 'Run persistent mercenary operations and contracts.',
    },
    {
      href: '/gameplay/encounters',
      icon: <AppIcon name="encounter" />,
      label: 'Encounters',
      description: 'Build and launch authored combat encounters.',
    },
    {
      href: '/gameplay/games',
      icon: <AppIcon name="play" />,
      label: 'Games',
      description: 'Resume active battles and review match history.',
    },
    {
      href: '/multiplayer',
      icon: <AppIcon name="gameplay" />,
      label: 'Multiplayer',
      badge: <ModeAvailabilityNotice mode="hosted" compact />,
      description:
        getModeNotice('hosted')?.sentence ??
        'Host or join networked battles with room codes.',
    },
  ];
}
