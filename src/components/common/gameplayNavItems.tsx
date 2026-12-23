import React from 'react';

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { AppIcon } from '@/components/ui/AppIcon';
import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

import type { NavItemConfig } from './TopBarMenu';

import {
  CampaignIcon,
  EncounterIcon,
  ForceIcon,
  GameIcon,
  GameplayIcon,
  PilotIcon,
  QuickGameIcon,
} from './icons/NavigationIcons';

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
      icon: <QuickGameIcon />,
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
      icon: <PilotIcon />,
      label: 'Pilots',
      description: 'Manage pilot rosters, skills, and assignments.',
    },
    {
      href: '/gameplay/forces',
      icon: <ForceIcon />,
      label: 'Forces',
      description: 'Organize lances, units, and campaign formations.',
    },
    {
      href: '/gameplay/campaigns',
      icon: <CampaignIcon />,
      label: 'Campaigns',
      description: 'Run persistent mercenary operations and contracts.',
    },
    {
      href: '/gameplay/encounters',
      icon: <EncounterIcon />,
      label: 'Encounters',
      description: 'Build and launch authored combat encounters.',
    },
    {
      href: '/gameplay/games',
      icon: <GameIcon />,
      label: 'Games',
      description: 'Resume active battles and review match history.',
    },
    {
      href: '/multiplayer',
      icon: <GameplayIcon />,
      label: 'Multiplayer',
      badge: <ModeAvailabilityNotice mode="hosted" compact />,
      description:
        getModeNotice('hosted')?.sentence ??
        'Host or join networked battles with room codes.',
    },
  ];
}
