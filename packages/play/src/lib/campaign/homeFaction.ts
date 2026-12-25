/**
 * The House or Clan a campaign serves. The wizard records its name as the
 * campaign's faction id; a campaign that names none has its kind of force
 * there instead, as every campaign made earlier does.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { factionCodesOf, factionNameOf } from '@/lib/starmap/factionNames';
import { isStarMapLoaded, starMap } from '@/lib/starmap/starMap';
import {
  CampaignType,
  isCampaignType,
  servesFaction,
} from '@/types/campaign/CampaignType';

type Named = Pick<ICampaign, 'factionId' | 'campaignType'>;

/** The faction's name as contracts keep it, or undefined when none is named. */
export const homeFaction = ({
  factionId,
  campaignType,
}: Named): string | undefined =>
  servesFaction(campaignType) && !isCampaignType(factionId)
    ? factionId
    : undefined;

/** Its MegaMek codes; empty when none is named. */
export const homeFactionCodes = (campaign: Named): readonly string[] => {
  const home = homeFaction(campaign);
  return home === undefined ? [] : factionCodesOf(home);
};

export interface IHomeFactionChoice {
  /** What the campaign keeps. */
  readonly name: string;
  readonly label: string;
}

/**
 * The factions a force of this kind can serve on `date`: those MegaMek marks
 * as playable, and for a House command only realms that hold a system. Needs
 * the star map.
 */
export function homeFactionChoices(
  type: CampaignType,
  date: Date,
): readonly IHomeFactionChoice[] {
  if (!servesFaction(type)) return [];
  const map = starMap();
  const clan = type === CampaignType.CLAN;
  const holders = new Set(
    clan ? [] : map.systemsOn(date).flatMap(({ factionCodes }) => factionCodes),
  );
  const choices = new Map<string, string>();
  for (const code of map.factionsOn(date)) {
    const is = (tag: string) => map.factionHasTag(code, tag);
    if (!is('PLAYABLE') || is('AGGREGATE') || is('CLAN') !== clan) continue;
    // ComStar and the Word of Blake are a kind of force of their own.
    if (code === 'CS' || code === 'WOB' || (!clan && !holders.has(code)))
      continue;
    const name = factionNameOf(code);
    const full = map.factionName(code) ?? name;
    if (choices.has(name)) continue;
    choices.set(name, clan || full === name ? full : `${name} (${full})`);
  }
  return Array.from(choices, ([name, label]) => ({ name, label })).sort(
    (a, b) => a.label.localeCompare(b.label),
  );
}

/** Whether a day of this campaign has to know who is at war. */
export const turnoverNeedsStarMap = (
  campaign: Named & Pick<ICampaign, 'options'>,
): boolean =>
  campaign.options.useTurnover && homeFaction(campaign) !== undefined;

/** Whether both names stand for one faction. */
export const isSameFaction = (a: string, b: string): boolean =>
  a.toLowerCase() === b.toLowerCase();

/**
 * Whether the campaign's faction is at war with `origin` on `date`. A faction
 * is never at war with its own people here, not even in a civil war. Answers
 * false while the star map is not loaded (turnoverNeedsStarMap).
 */
export function isEnemyOfHome(
  campaign: Named,
  origin: string | undefined,
  date: Date,
): boolean {
  const home = homeFaction(campaign);
  if (
    home === undefined ||
    origin === undefined ||
    isSameFaction(home, origin) ||
    !isStarMapLoaded()
  )
    return false;
  return factionCodesOf(home).some((own) =>
    factionCodesOf(origin).some((code) =>
      starMap().diplomacy.isAtWar(own, code, date),
    ),
  );
}
