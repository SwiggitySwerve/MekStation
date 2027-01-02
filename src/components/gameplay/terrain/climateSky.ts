/** The sky of each climate in the 3D view, and the one that applies. */
import type { SiteClimate } from '@/types/battlefield/SiteProfile';
import type { IEnvironmentalConditions } from '@/types/gameplay/EnvironmentalConditions';

import { isAirless } from '@/types/unit/CombatUnitFamily';

export interface IClimateSky {
  /** Where the land ends. The land fades into it. */
  readonly horizon: string;
  readonly middle: string;
  readonly top: string;
  readonly stars?: true;
}

export const CLIMATE_SKY: Readonly<Record<SiteClimate, IClimateSky>> = {
  temperate: { horizon: '#a9c0c2', middle: '#6297bd', top: '#356892' },
  wet: { horizon: '#a3b0ae', middle: '#7c929c', top: '#536e7d' },
  tropical: { horizon: '#a8c9bf', middle: '#4b9dba', top: '#1f6c94' },
  dry: { horizon: '#c4bb9c', middle: '#88a5ae', top: '#4f7a95' },
  desert: { horizon: '#dcc59d', middle: '#cdaf82', top: '#8f9492' },
  scorched: { horizon: '#d0935a', middle: '#ab6b44', top: '#693e35' },
  cold: { horizon: '#b6c5cb', middle: '#87a3b5', top: '#547891' },
  frozen: { horizon: '#ccd7dc', middle: '#a9becb', top: '#7c9aae' },
  airless: {
    horizon: '#1c1d21',
    middle: '#0a0b0e',
    top: '#030304',
    stars: true,
  },
  toxic: { horizon: '#a9a767', middle: '#858b50', top: '#4d5b3d' },
  volcanic: { horizon: '#85604f', middle: '#5d4946', top: '#302c30' },
};

/** The climate to show: air too thin for weather, then the map's own. */
export function skyClimate(
  conditions:
    | Pick<IEnvironmentalConditions, 'atmosphere' | 'taint'>
    | undefined,
  site: SiteClimate | undefined,
): SiteClimate {
  if (isAirless(conditions?.atmosphere)) return 'airless';
  if (site) return site;
  return conditions?.taint === 'toxic' ? 'toxic' : 'temperate';
}
