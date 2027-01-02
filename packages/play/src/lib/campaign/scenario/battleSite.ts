/**
 * The place of its planet a contract battle is fought at (the option Planet
 * Maps). A site is drawn once, when the battle is offered, and stays with it:
 * nothing draws it again from its number. Rules: contracts/RULES.md.
 *
 * @module campaign/scenario/battleSite
 */
import type {
  IClimateFacts,
  SiteChoices,
} from '@/types/battlefield/SiteOptions';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IBattleSite,
  IContractBattle,
} from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { climateFactsOf } from '@/lib/starmap/climateFacts';
import { starMap } from '@/lib/starmap/starMap';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generatorVersion';
import { battleSiteSchema } from '@/utils/gameplay/battlefield/siteSchema';

import type { contractPlanetConditions } from './scenarioConditions';

import { createKeyedRandom } from '../utils/campaignRng';

/** The smallest mission map (`missionMapRadius`): a larger one takes any site it takes. */
export const SITE_RADIUS = 8;

/**
 * The map number of a battle and then its site number. They come from a stream
 * of the battle's own, so no other draw of its day moves.
 */
function siteNumbers(
  campaign: Pick<ICampaign, 'id'>,
  battleId: string,
): Pick<IBattleSite, 'seed' | 'siteNumber'> {
  const random = createKeyedRandom(campaign, `${battleId}:site`);
  const number = () => Math.floor(random() * 0x100000000);
  return { seed: number(), siteNumber: number() };
}

/** What decides the sites of a contract's planet; none over an asteroid belt or in an unknown system. */
export function siteFacts(
  { systemId }: Pick<IContract, 'systemId'>,
  date: Date,
): IClimateFacts | undefined {
  const id = starMap().resolveId(systemId);
  const facts = id && climateFactsOf(id, date);
  return facts && facts.kind !== 'belt' ? facts : undefined;
}

/** The site of this number on a contract's planet, where it has any. */
export function profileOn(
  contract: Pick<IContract, 'systemId'>,
  date: Date,
  siteNumber: number,
  choices: SiteChoices,
): ISiteProfile | undefined {
  const facts = siteFacts(contract, date);
  return facts && siteProfile(facts, siteNumber, choices, SITE_RADIUS);
}

/**
 * The site of the battle with this id, offered on `date`: always the same one.
 * Undefined without Planet Maps, over an asteroid belt and in a system the map
 * does not know. Needs the star map (loadStarMap).
 */
export function drawBattleSite(
  campaign: Pick<ICampaign, 'id' | 'options'>,
  contract: Pick<IContract, 'systemId'>,
  battleId: string,
  date: Date,
): IBattleSite | undefined {
  if (!campaign.options.planetMaps) return undefined;
  const { seed, siteNumber } = siteNumbers(campaign, battleId);
  const profile = profileOn(contract, date, siteNumber, {});
  return (
    profile && {
      profile,
      seed,
      siteNumber,
      generatorVersion: GENERATOR_VERSION,
    }
  );
}

/** The planet's conditions with the heat of the site; air and gravity stay the planet's. */
export const siteConditions = (
  planet: ReturnType<typeof contractPlanetConditions>,
  site: IBattleSite | undefined,
): ReturnType<typeof contractPlanetConditions> =>
  site ? { ...planet, temperature: site.profile.celsius } : planet;

/**
 * The site a force on its way to `battle` is intercepted at: hills near it, in
 * the same climate, latitude and heat, on a map of its own. The ground of
 * `battle` itself where there are no such hills, and nothing where it has no
 * site that can be read. Needs the star map (loadStarMap) when it has one.
 */
export function interceptionSite(
  campaign: Pick<ICampaign, 'id' | 'currentDate'>,
  contract: Pick<IContract, 'systemId'>,
  battle: Pick<IContractBattle, 'site'>,
  battleId: string,
): IBattleSite | undefined {
  // The co-op server hands over battles as they were saved.
  const { data: site } = battleSiteSchema.safeParse(battle.site);
  if (!site) return undefined;
  const { climate, latitude, celsius } = site.profile;
  const hills = (): ISiteProfile | undefined => {
    try {
      return profileOn(contract, campaign.currentDate, site.siteNumber, {
        climate,
        latitude,
        landform: 'hills',
      });
    } catch (error) {
      if (error instanceof RangeError) return undefined;
      throw error;
    }
  };
  const near = hills();
  return {
    ...site,
    // Its water is frozen or not by its own heat, so another heat is no use.
    profile: near?.celsius === celsius ? near : site.profile,
    seed: siteNumbers(campaign, battleId).seed,
  };
}
