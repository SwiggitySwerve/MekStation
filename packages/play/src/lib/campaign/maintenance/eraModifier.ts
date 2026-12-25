/**
 * The era modifier of a campaign's faction, which useEraMods adds to every
 * maintenance check and refit roll (MekHQ e7adc2c6f unit/Maintenance.java:732-734,
 * Campaign.java:4667-4669, universe/Faction.java:285-312).
 *
 * The numbers are `eraMods` of mm-data 50f7efef data/universe/factions:
 * MERC.yml:41 and PIR.yml:37, DC.yml:41, FS.yml:38, LA.yml:43 and FWL.yml:42,
 * CC.yml:39. CS.yml, WOB.yml and CLAN.yml list none. A House Command names no
 * House, so it reads the row Draconis, Davion, Lyran and Free Worlds share,
 * unless its faction is Capellan.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignType } from '@/types/campaign/CampaignType';

/**
 * The year before which each era but the last ends (Faction.java:87): Age of
 * War, Reunification War, Star League, the four Succession Wars, Clan
 * Invasion, Jihad, Dark Age. ilClan follows. Not the eras of `ERA_DEFINITIONS`.
 */
const ERA_ENDS = [2570, 2598, 2785, 2828, 2864, 3028, 3050, 3067, 3086, 3151];

const MERCENARY = [1, 1, 1, 1, 1, 2, 2, 1, 0, 1, 1];
const FOUR_HOUSES = [0, 0, 0, 1, 1, 2, 2, 0, 0, 1, 0];
const CAPELLAN = [1, 0, 0, 1, 1, 2, 2, 1, 0, 1, 0];
const CAPELLAN_IDS = ['liao', 'capellan-confederation', 'CC'];

const ROWS: Readonly<Record<CampaignType, readonly number[]>> = {
  [CampaignType.MERCENARY]: MERCENARY,
  [CampaignType.PIRATE]: MERCENARY,
  [CampaignType.HOUSE_COMMAND]: FOUR_HOUSES,
  [CampaignType.COMSTAR]: [],
  [CampaignType.CLAN]: [],
};

/** What the era adds to a check on `date`; 0 while useEraMods is off. */
export function eraCheckModifier(
  {
    campaignType,
    factionId,
    options,
  }: Pick<ICampaign, 'campaignType' | 'factionId' | 'options'>,
  date: Date,
): number {
  if (!options.useEraMods) return 0;
  const row = CAPELLAN_IDS.includes(factionId) ? CAPELLAN : ROWS[campaignType];
  const era = ERA_ENDS.findIndex((end) => date.getUTCFullYear() < end);
  return row[era < 0 ? ERA_ENDS.length : era] ?? 0;
}
