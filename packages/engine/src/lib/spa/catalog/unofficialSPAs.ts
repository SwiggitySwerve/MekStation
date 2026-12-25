/**
 * Unofficial / legacy SPAs (13).
 * Source: MegaMek OptionsConstants.java — unofficial flags block.
 */

import type { ISPADefinition } from '@/types/spa/SPADefinition';

import { gunnery, support } from './builders';

export const UNOFFICIAL_SPAS: readonly ISPADefinition[] = [
  {
    id: 'ei_implant',
    displayName: 'EI Implant',
    description:
      "Clan Enhanced Imaging: -1 on physical attacks and on a Mek's piloting rolls, and less darkness penalty. A hit on internal structure wounds the pilot on a 2D6 roll under 7.",
    category: 'bioware',
    source: 'Legacy',
    xpCost: null,
    isFlaw: false,
    isOriginOnly: true,
    pipelines: ['to-hit'],
    requiresDesignation: false,
  },
  gunnery({
    id: 'gunnery_laser',
    displayName: 'Gunnery: Energy',
    description: 'Unofficial specialization: -1 to-hit with energy weapons.',
    source: 'Unofficial',
    requiresDesignation: false,
  }),
  gunnery({
    id: 'gunnery_missile',
    displayName: 'Gunnery: Missile',
    description: 'Unofficial specialization: -1 to-hit with missile weapons.',
    source: 'Unofficial',
  }),
  gunnery({
    id: 'gunnery_ballistic',
    displayName: 'Gunnery: Ballistic',
    description: 'Unofficial specialization: -1 to-hit with ballistic weapons.',
    source: 'Unofficial',
  }),
  support({
    id: 'clan_pilot_training',
    displayName: 'Clan Pilot Training',
    description: 'Unofficial flaw: +1 physical attack penalty.',
    source: 'Unofficial',
    category: 'piloting',
    isFlaw: true,
    xpCost: -15,
    pipelines: ['to-hit'],
  }),
  support({
    id: 'some_like_it_hot',
    displayName: 'Some Like It Hot',
    description:
      'Unofficial: removes one point of heat-induced to-hit penalty.',
    source: 'Unofficial',
    pipelines: ['heat', 'to-hit'],
  }),
  support({
    id: 'weathered',
    displayName: 'Weathered',
    description: '-1 to-hit when weather makes a shot harder.',
    source: 'Unofficial',
    pipelines: ['to-hit'],
  }),
  support({
    id: 'allweather',
    displayName: 'All Weather',
    description: 'Ignore weather-related PSR penalties.',
    source: 'Unofficial',
    pipelines: ['psr'],
  }),
  support({
    id: 'blind_fighter',
    displayName: 'Blind Fighter',
    description: '-1 to-hit when darkness makes a shot harder.',
    source: 'Unofficial',
    pipelines: ['to-hit'],
  }),
  support({
    id: 'sensor_geek',
    missingSystem: 'sensors',
    displayName: 'Sensor Geek',
    description: '-2 bonus on sensor detection checks.',
    source: 'Unofficial',
    pipelines: ['sensors'],
  }),
  support({
    id: 'small_pilot',
    displayName: 'Small Pilot',
    description: 'Fits in small cockpits without the usual skill penalty.',
    source: 'Unofficial',
    pipelines: ['special'],
    isOriginOnly: true,
  }),
  support({
    id: 'flaw_unfit',
    displayName: 'Unfit',
    description: 'In a campaign: twice the fatigue from a battle.',
    source: 'Unofficial',
    category: 'toughness',
    isFlaw: true,
    xpCost: -40,
    replaces: 'atow_fit',
  }),
  support({
    id: 'unofficial_hypochondriac',
    displayName: 'Hypochondriac',
    description:
      'In a campaign: injuries are 1 harder to heal under Alternate Medical.',
    source: 'Unofficial',
    category: 'toughness',
    isFlaw: true,
    xpCost: -20,
  }),
];
