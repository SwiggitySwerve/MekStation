/**
 * Miscellaneous (7), Infantry (2), and ATOW (2) SPAs.
 * Source: MegaMek OptionsConstants.java + ATOW supplement.
 */

import type { ISPADefinition } from '@/types/spa/SPADefinition';

import { support } from './builders';

export const MISC_SPAS: readonly ISPADefinition[] = [
  support({
    id: 'eagle_eyes',
    displayName: "Eagle's Eyes",
    description: 'Mines go off under this unit on 2 more than usual.',
    pipelines: ['sensors'],
  }),
  support({
    id: 'env_specialist',
    displayName: 'Environmental Specialist',
    description:
      'Choose Fog, Light, Rain, Snow, or Wind: take 1 off what it adds to shots. Fog and Light also cost less MP, Light eases physical attacks, and Rain and Wind ease piloting rolls.',
    requiresDesignation: true,
    designationType: 'terrain',
    pipelines: ['to-hit'],
  }),
  support({
    id: 'forward_observer',
    displayName: 'Forward Observer',
    description:
      '-2 artillery fire adjustment, -1 gunnery when spotting. Indirect-fire spotting: cancels the +1 spotter-walked modifier regardless of movement type (base +1 indirect penalty still applies). Mirrors MegaMek MISC_FORWARD_OBSERVER.',
    pipelines: ['to-hit'],
  }),
  support({
    id: 'human_tro',
    displayName: 'Human TRO',
    description:
      '+1 on the critical hit roll of weapon hits on the chosen unit type.',
    pipelines: ['critical-hit'],
    requiresDesignation: true,
    designationType: 'unit_type',
  }),
  support({
    id: 'iron_man',
    displayName: 'Iron Man',
    description: 'Ammo-explosion damage never exceeds 1 pilot hit.',
    category: 'toughness',
    pipelines: ['consciousness'],
  }),
  support({
    id: 'pain_resistance',
    displayName: 'Pain Resistance',
    description: '+1 consciousness rolls.',
    source: 'MaxTech',
    category: 'toughness',
    pipelines: ['consciousness', 'to-hit'],
  }),
  support({
    id: 'tactical_genius',
    displayName: 'Tactical Genius',
    description: 'One free initiative reroll per turn.',
    category: 'tactical',
    pipelines: ['initiative'],
  }),
];

export const INFANTRY_SPAS: readonly ISPADefinition[] = [
  {
    id: 'foot_cav',
    displayName: 'Foot Cavalry',
    description: '+1 MP on foot or jumping; easier going for leg infantry.',
    category: 'infantry',
    source: 'CamOps',
    xpCost: 15,
    isFlaw: false,
    isOriginOnly: false,
    pipelines: ['movement'],
    requiresDesignation: false,
  },
  {
    id: 'urban_guerrilla',
    displayName: 'Urban Guerrilla',
    description:
      '+1 to be hit in urban terrain; sheltered on roads and pavement.',
    category: 'infantry',
    source: 'CamOps',
    xpCost: 15,
    isFlaw: false,
    isOriginOnly: false,
    pipelines: ['psr', 'to-hit'],
    requiresDesignation: false,
  },
];

export const ATOW_SPAS: readonly ISPADefinition[] = [
  {
    id: 'atow_combat_sense',
    displayName: 'Combat Sense',
    description:
      'While this pilot leads the force, its initiative keeps the best two of three dice.',
    category: 'tactical',
    source: 'ATOW',
    xpCost: 50,
    isFlaw: false,
    isOriginOnly: true,
    pipelines: ['initiative'],
    requiresDesignation: false,
  },
  {
    id: 'atow_combat_paralysis',
    displayName: 'Combat Paralysis',
    description:
      'While this pilot leads the force, its initiative keeps the worst two of three dice.',
    category: 'tactical',
    source: 'ATOW',
    xpCost: -25,
    isFlaw: true,
    isOriginOnly: true,
    pipelines: ['initiative'],
    requiresDesignation: false,
  },
  {
    id: 'atow_fit',
    displayName: 'Fit',
    description:
      'In a campaign: half the fatigue from a battle, at least 1 point, and injuries are 1 easier to heal under Alternate Medical.',
    category: 'toughness',
    source: 'ATOW',
    xpCost: 40,
    isFlaw: false,
    isOriginOnly: false,
    replaces: 'flaw_unfit',
    pipelines: [],
    requiresDesignation: false,
  },
];
