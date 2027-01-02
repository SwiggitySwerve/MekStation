/** The map a launch page shows, to compare with the one the battle is fought on. */
import type { Locator } from '@playwright/test';

interface IHex {
  readonly coordinate: { readonly q: number; readonly r: number };
  readonly features: readonly { readonly type: string }[];
}

/** The layers of a hex from the bottom up. A page names only the top one. */
const LAYERS = [
  ['water'],
  ['clear', 'sand', 'snow', 'ice'],
  ['pavement'],
  ['road'],
  ['bridge'],
  ['mud', 'swamp'],
  ['rough', 'rubble'],
  ['light_woods'],
  ['heavy_woods', 'jungle', 'planted_field'],
  ['heavy_industrial'],
  ['building'],
];
const layerOf = (type: string): number => {
  const layer = LAYERS.findIndex((types) => types.includes(type));
  if (layer < 0) throw new Error(`No layer for the terrain ${type}`);
  return layer;
};

/** What lies on top of each hex of a board, as `shownGround` reads it off a page. */
export const groundOf = (hexes: readonly IHex[]): readonly string[] =>
  hexes
    .map(({ coordinate: { q, r }, features }) => {
      const [top] = features
        .map(({ type }) => type)
        .sort((a, b) => layerOf(b) - layerOf(a));
      return `hex-${q}-${r} ${top ?? 'clear'}`;
    })
    .filter((hex) => !hex.endsWith(' clear'))
    .sort();

/** What lies on top of each hex of the map in a panel; clear hexes are left out. */
export const shownGround = (panel: Locator): Promise<readonly string[]> =>
  panel
    .locator('[data-terrain]:not([data-terrain="clear"])')
    .evaluateAll((hexes) =>
      hexes
        .map(
          (hex) =>
            `${hex.getAttribute('data-testid')} ${hex.getAttribute('data-terrain')}`,
        )
        .sort(),
    );

/** Temperate hills without water, which another climate can take on Terra. */
export const HILL_SITE = {
  profile: {
    version: 1,
    climate: 'temperate',
    latitude: 'equatorial',
    celsius: 18,
    landform: 'hills',
    water: 'none',
    relief: 0.4,
    moisture: 0.51,
    plants: 'woods',
    vegetation: 0.17,
    groundCover: [{ terrain: 'rough', share: 0.05 }],
    settlement: 'none',
    style: 'open',
    airless: false,
    sources: {
      climate: 'choice',
      latitude: 'drawn',
      celsius: 'planet',
      moisture: 'planet',
      airless: 'choice',
      landform: 'choice',
      water: 'choice',
      settlement: 'choice',
      relief: 'drawn',
      vegetation: 'drawn',
      plants: 'assumed',
      groundCover: 'assumed',
      style: 'assumed',
    },
  },
  seed: 4711,
  siteNumber: 1,
  generatorVersion: 2,
};
