import type { IBattleModifier } from '@/types/scenario';

import { BiomeType, ModifierEffect } from '@/types/scenario';

export const HEAVY_FOG: IBattleModifier = {
  id: 'heavy_fog',
  name: 'Heavy Fog',
  effect: ModifierEffect.Neutral,
  applicability: {
    weight: 20,
    biomes: [
      BiomeType.Swamp,
      BiomeType.Forest,
      BiomeType.Plains,
      BiomeType.Arctic,
    ],
  },
  implementation: {
    type: 'terrain_effect',
    parameters: {},
    conditions: { fog: 'heavy_fog' },
  },
  tags: ['weather', 'visibility', 'neutral'],
  description:
    'Dense fog blankets the battlefield. Energy weapon attacks suffer a +1 to-hit modifier and ground movement costs 2 extra MP per hex.',
};

export const NIGHT_BATTLE: IBattleModifier = {
  id: 'night_battle',
  name: 'Night Battle',
  effect: ModifierEffect.Neutral,
  applicability: {
    weight: 15,
    exclusiveWith: ['heavy_fog', 'dust_storm'],
  },
  implementation: {
    type: 'terrain_effect',
    parameters: {},
    conditions: { light: 'night' },
  },
  tags: ['weather', 'night', 'visibility'],
  description:
    'The battle takes place at night. Attacks suffer a +2 to-hit modifier and ground movement costs 1 extra MP per hex.',
};

export const EXTREME_HEAT: IBattleModifier = {
  id: 'extreme_heat',
  name: 'Extreme Heat',
  effect: ModifierEffect.Negative,
  applicability: {
    weight: 15,
    biomes: [BiomeType.Desert, BiomeType.Volcanic, BiomeType.Badlands],
  },
  implementation: {
    type: 'terrain_effect',
    parameters: {},
    conditions: { temperature: 'extreme_heat' },
  },
  tags: ['weather', 'heat', 'difficulty'],
  description:
    'Scorching temperatures hamper cooling. All units dissipate 2 less heat per turn.',
};

export const FREEZING_CONDITIONS: IBattleModifier = {
  id: 'freezing_conditions',
  name: 'Freezing Conditions',
  effect: ModifierEffect.Positive,
  applicability: {
    weight: 12,
    biomes: [BiomeType.Arctic],
  },
  implementation: {
    type: 'terrain_effect',
    parameters: {},
    conditions: { temperature: 'extreme_cold' },
  },
  tags: ['weather', 'cold', 'help'],
  description:
    'Sub-zero temperatures improve cooling. All units dissipate 2 additional heat per turn.',
};

export const DUST_STORM: IBattleModifier = {
  id: 'dust_storm',
  name: 'Dust Storm',
  effect: ModifierEffect.Neutral,
  applicability: {
    weight: 10,
    biomes: [BiomeType.Desert, BiomeType.Badlands, BiomeType.Plains],
    exclusiveWith: ['heavy_fog', 'night_battle'],
  },
  implementation: {
    type: 'terrain_effect',
    parameters: {},
    conditions: { blowingSand: true, wind: 'moderate' },
  },
  tags: ['weather', 'visibility', 'neutral'],
  description:
    'A gale drives blowing sand across the field. Energy weapon and missile attacks suffer a +1 to-hit modifier.',
};
