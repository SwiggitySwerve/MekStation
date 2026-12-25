/**
 * The enemy and weather a shared quick skirmish always meets.
 *
 * Board tests read distances, sight lines and target names. A drawn enemy
 * follows the faction force tables, so every change of a table would move
 * them. quick-play.spec.ts covers the draw itself.
 */
import type { Page } from '@playwright/test';

/** Chassis, variant, Battle Value and tons of each enemy by its catalog id. */
const DESIGNS = {
  'awesome-aws-8q': ['Awesome', 'AWS-8Q', 1605, 80],
  'marauder-mad-3r': ['Marauder', 'MAD-3R', 1363, 75],
  'phoenix-hawk-pxh-1': ['Phoenix Hawk', 'PXH-1', 1041, 45],
  'shadow-hawk-shd-2h': ['Shadow Hawk', 'SHD-2H', 1064, 55],
  'stinger-stg-3r': ['Stinger', 'STG-3R', 359, 20],
  'thunderbolt-tdr-5s': ['Thunderbolt', 'TDR-5S', 1335, 65],
  'warhammer-whm-6r': ['Warhammer', 'WHM-6R', 1299, 70],
  'wasp-wsp-1a': ['Wasp', 'WSP-1A', 384, 20],
} as const;

const WEATHER = {
  'Dust Storm': { blowingSand: true, wind: 'moderate' },
  'Heavy Fog': { fog: 'heavy_fog' },
  'Night Battle': { light: 'night' },
} as const;

interface FixedOpponent {
  readonly units: readonly (keyof typeof DESIGNS)[];
  readonly weather?: keyof typeof WEATHER;
}

/** By the player's units in the order they were picked. */
const OPPONENTS: Readonly<Record<string, FixedOpponent>> = {
  'atlas-as7-d': { units: ['awesome-aws-8q'] },
  'wolverine-wvr-6r': { units: ['warhammer-whm-6r'] },
  'atlas-as7-d marauder-mad-3r': {
    units: ['awesome-aws-8q', 'thunderbolt-tdr-5s'],
    weather: 'Dust Storm',
  },
  'wolverine-wvr-6r marauder-mad-3r': {
    units: ['awesome-aws-8q', 'stinger-stg-3r', 'wasp-wsp-1a'],
    weather: 'Heavy Fog',
  },
  'marauder-mad-3r atlas-as7-d wolverine-wvr-6r hunchback-hbk-4g': {
    units: [
      'awesome-aws-8q',
      'thunderbolt-tdr-5s',
      'shadow-hawk-shd-2h',
      'warhammer-whm-6r',
    ],
    weather: 'Night Battle',
  },
  'atlas-as7-d marauder-mad-3r wolverine-wvr-6r locust-lct-1v hunchback-hbk-4g shadow-hawk-shd-2h wolverine-wvr-6r hunchback-hbk-4g':
    {
      units: [
        'awesome-aws-8q',
        'thunderbolt-tdr-5s',
        'shadow-hawk-shd-2h',
        'warhammer-whm-6r',
        'stinger-stg-3r',
        'marauder-mad-3r',
        'wasp-wsp-1a',
        'phoenix-hawk-pxh-1',
      ],
      weather: 'Heavy Fog',
    },
};

/**
 * Put the fixed enemy in place of the drawn one, before the battle starts.
 * A force without an entry keeps its draw. `calm` leaves the weather out.
 */
export async function fixQuickSkirmishOpponent(
  page: Page,
  calm: boolean,
): Promise<void> {
  await page.evaluate(
    ({ opponents, designs, weather, calm }) => {
      const store = window.__ZUSTAND_STORES__!.quickGame;
      const { game } = store.getState();
      const drawn = game?.opponentForce;
      const { scenario } = game ?? {};
      if (!game || !drawn || !scenario)
        throw new Error('No generated scenario');
      const fixed =
        opponents[
          game.playerForce.units.map((unit) => unit.sourceUnitId).join(' ')
        ];
      if (!fixed) return;
      const units = fixed.units.map((id, index) => {
        const [chassis, variant, bv, tonnage] = designs[id];
        const name = `${chassis} ${variant}`;
        return {
          ...drawn.units[0],
          instanceId: `fixed-opponent-${index + 1}`,
          sourceUnitId: id,
          name,
          chassis,
          variant,
          bv,
          baseBV: bv,
          tonnage,
          gunnery: 4,
          piloting: 5,
        };
      });
      const total = (key: 'bv' | 'tonnage') =>
        units.reduce((sum, unit) => sum + unit[key], 0);
      const name = calm ? undefined : fixed.weather;
      const modifiers = name && [
        {
          id: name.toLowerCase().replace(' ', '_'),
          name,
          description: name,
          effect: 'neutral',
          applicability: { weight: 1 },
          implementation: {
            type: 'terrain_effect',
            parameters: {},
            conditions: weather[name],
          },
        },
      ];
      store.setState({
        game: {
          ...game,
          opponentForce: {
            ...drawn,
            units,
            totalBV: total('bv'),
            totalTonnage: total('tonnage'),
          },
          scenario: {
            ...scenario,
            modifiers: (modifiers ??
              []) as unknown as typeof scenario.modifiers,
          },
        },
      });
    },
    { opponents: OPPONENTS, designs: DESIGNS, weather: WEATHER, calm },
  );
}
