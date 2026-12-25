import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { CLAN_EMPLOYERS } from '../contracts/contractMarketConstants';
import { BATTLE_OF_TUKAYYID } from '../markets/unitMarket';

/**
 * Whether the employer takes a Clan enemy's salvage for itself and pays for it
 * (MekHQ e7adc2c6f AbstractContract.java:1204-1211): the option is on, the
 * enemy is a Clan, the employer is not, and Tukayyid is not yet past.
 */
export const employerKeepsClanSalvage = (
  campaign: Pick<ICampaign, 'options' | 'currentDate'>,
  { employerId, targetId }: Pick<IContract, 'employerId' | 'targetId'>,
): boolean =>
  campaign.options.useClanSalvageClause === true &&
  CLAN_EMPLOYERS.includes(targetId) &&
  !CLAN_EMPLOYERS.includes(employerId) &&
  campaign.currentDate.getTime() <= BATTLE_OF_TUKAYYID;
