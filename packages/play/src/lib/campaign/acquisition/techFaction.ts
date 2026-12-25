/**
 * Which of MegaMek's technology factions a campaign counts as (MekHQ e7adc2c6f
 * force/AbstractForce.java:262-287). MekHQ compares the wrong one of two code
 * columns and so never finds the Free Worlds League, the Lyrans, the Magistracy,
 * mercenaries and half the Clans; here they are found.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { factionCodesOf } from '@/lib/starmap/factionNames';
import { CampaignType } from '@/types/campaign/CampaignType';

import { homeFaction } from '../homeFaction';

/**
 * The star map's names of the other factions that brought technology out. The
 * server asks without the map, so its answer may not depend on it.
 */
const CODE_BY_NAME: Readonly<Record<string, string>> = {
  'federated commonwealth': 'FC',
  'free rasalhague republic': 'FRR',
  'magistracy of canopus': 'MOC',
  'taurian concordat': 'TC',
  'calderon protectorate': 'CDP',
  'circinus federation': 'CIR',
  'marian hegemony': 'MH',
  'outworlds alliance': 'OA',
  'terran hegemony': 'TH',
  'terran alliance': 'TA',
  'republic of the sphere': 'ROS',
  'clan blood spirit': 'CBS',
  'clan burrock': 'CB',
  'clan cloud cobra': 'CCC',
  'clan coyote': 'CCO',
  'clan fire mandrill': 'CFM',
  'clan goliath scorpion': 'CGS',
  "clan hell's horses": 'CHH',
  'clan ice hellion': 'CIH',
  'clan mongoose': 'CMG',
  'clan nova cat': 'CNC',
  'clan sea fox': 'CDS',
  'clan smoke jaguar': 'CSJ',
  'clan snow raven': 'CSR',
  'clan star adder': 'CSA',
  'clan steel viper': 'CSV',
  'clan widowmaker': 'CWI',
  'clan wolf-in-exile': 'CWIE',
  'clan wolverine': 'CWOV',
};

export type TechUser = Pick<ICampaign, 'campaignType' | 'factionId'> & {
  readonly options: Pick<ICampaign['options'], 'factionIntroductionYears'>;
};

/**
 * The codes the campaign goes by, or undefined while its option is off and who
 * first had a technology does not matter. Empty for a force that names nobody
 * and for a faction that brought nothing out.
 */
export function techFactionCodes(
  campaign: TechUser,
): readonly string[] | undefined {
  if (!campaign.options.factionIntroductionYears) return undefined;
  const { campaignType, factionId } = campaign;
  if (campaignType === CampaignType.COMSTAR || factionId === 'comstar')
    return ['CS'];
  if (campaignType === CampaignType.MERCENARY) return ['MERC'];
  const home = homeFaction(campaign);
  if (home === undefined) return [];
  const code = CODE_BY_NAME[home.toLowerCase()];
  return code === undefined ? factionCodesOf(home) : [code];
}
