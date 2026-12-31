/** The pigments shared by tabletop brush strokes and Orbit's ground washes.
 * Blend these into the relief-adjusted surface fill, leaving its value dominant.
 * @spec docs/features/playing-a-battle.md
 */
import type { TabletopSurfaceKind } from './TabletopTile.surface';

interface ITerrainInk {
  readonly light: string;
  readonly dark: string;
}

export const terrainInk: Readonly<Record<TabletopSurfaceKind, ITerrainInk>> = {
  grass: { light: '#e0d58c', dark: '#36563a' },
  woods: { light: '#b8bd73', dark: '#233f30' },
  rough: { light: '#ecdaa9', dark: '#554b3b' },
  rubble: { light: '#dcd2b6', dark: '#4c4640' },
  pavement: { light: '#d5d4c5', dark: '#465051' },
  shallowWater: { light: '#d0eee0', dark: '#286871' },
  deepWater: { light: '#91cbc9', dark: '#173e58' },
  sand: { light: '#ffedb9', dark: '#9b6b3e' },
  mud: { light: '#c3aa7e', dark: '#4b3f30' },
  snow: { light: '#fffdf5', dark: '#839daa' },
  ice: { light: '#edfafa', dark: '#618b9e' },
  swamp: { light: '#b5be88', dark: '#2c4941' },
  field: { light: '#e4ce79', dark: '#68552e' },
  industrial: { light: '#cec6a8', dark: '#3e4547' },
};
