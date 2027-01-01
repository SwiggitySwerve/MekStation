/**
 * A contract battle on the ground the host of a co-op campaign chose. Another
 * climate is another battle: its site, heat and weather change together, so the
 * map, the air rule and the match read the same conditions. The launch page and
 * the launch both ask here. The battle stored in the campaign is never changed.
 *
 * @module campaign/scenario/battleOnGround
 */
import type { ISiteOption } from '@/types/battlefield/SiteOptions';
import type { SiteClimate } from '@/types/battlefield/SiteProfile';
import type {
  IBattleSite,
  IContractBattle,
} from '@/types/campaign/ContractBattle';
import type { IImportedBoard, TerrainPreset } from '@/types/encounter';

import { siteOptions } from '@/utils/gameplay/battlefield/climate';

import { siteFacts, profileOn, SITE_RADIUS } from './battleSite';
import { withoutImpossibleWeather } from './weatherRestrictions';

/** What the host fights on instead of the ground of the offer. */
export type MissionGround =
  | { readonly terrain: TerrainPreset; readonly mapNumber?: number }
  | { readonly board: IImportedBoard }
  | { readonly climate: SiteClimate };

export interface IBattleOnGround {
  readonly battle: IContractBattle;
  /** Why the climate asked for cannot be; the battle is then the one offered. */
  readonly refused?: string;
  /** Said when the new degrees took the offer's weather away. */
  readonly weather?: string;
}

/** The player reads this where the contract's world gives no site. */
const NO_WORLD = 'The star map has no ground for this planet.';

const offeredOn = ({ offeredOn: day }: IContractBattle): Date =>
  new Date(`${day}T00:00:00.000Z`);

/** What stays of a site when its climate changes. */
const keptOf = ({ profile }: IBattleSite) => ({
  landform: profile.landform,
  water: profile.water,
  settlement: profile.settlement,
});

/**
 * `battle` in the climate of `ground`; on every other ground, and in its own
 * climate, the battle itself. Needs the star map (loadStarMap) for another
 * climate.
 */
export function battleOnGround(
  battle: IContractBattle,
  systemId: string,
  ground: MissionGround | null | undefined,
): IBattleOnGround {
  const { site, conditions } = battle;
  if (
    !site ||
    !ground ||
    !('climate' in ground) ||
    ground.climate === site.profile.climate
  )
    return { battle };
  try {
    const profile = profileOn(
      { systemId },
      offeredOn(battle),
      site.siteNumber,
      {
        climate: ground.climate,
        ...keptOf(site),
      },
    );
    if (!profile) return { battle, refused: NO_WORLD };
    const { weather, wind } = conditions;
    // Only the degrees are new: the offer already had this air.
    const fits = withoutImpossibleWeather(
      { weather, wind },
      { pressure: 'standard', celsius: profile.celsius },
    );
    return {
      battle: {
        ...battle,
        site: { ...site, profile },
        conditions: {
          ...conditions,
          ...(weather && { weather: fits.weather }),
          temperature: profile.celsius,
        },
      },
      ...(weather !== undefined &&
        fits.weather !== weather && {
          weather: `${weather === 'sleet' ? 'Sleet' : 'Snow'} is ruled out by the heat.`,
        }),
    };
  } catch (error) {
    if (error instanceof RangeError) return { battle, refused: error.message };
    throw error;
  }
}

/**
 * The climates this planet can have under the landform, water and settlement of
 * the offer. One it cannot have says why. None for a battle without a site.
 * Needs the star map (loadStarMap).
 */
export function climatesOf(
  { site, ...battle }: IContractBattle,
  systemId: string,
): readonly ISiteOption<SiteClimate>[] {
  if (!site) return [];
  const own = site.profile.climate;
  const facts = siteFacts({ systemId }, offeredOn(battle));
  if (!facts) return [{ value: own }];
  return siteOptions(keptOf(site), SITE_RADIUS, facts).climate.map((option) =>
    // The offer stands, whatever today's rules say of it.
    option.value === own ? { value: own } : option,
  );
}
