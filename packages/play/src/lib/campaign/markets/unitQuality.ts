/**
 * The quality of a unit market offer under the campaign's setting.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { UnitMarketType } from '@/types/campaign/markets/marketTypes';
import { QUALITY_ORDER } from '@/types/campaign/quality/PartQuality';
import { itemAt } from '@/utils/indexed';

import { roll2d6 } from '../utils/campaignDice';

/**
 * Added to the 2d6 roll of the markets whose quality is rolled. The black
 * market is forced to A or F either way (MekHQ e7adc2c6f
 * UnitMarketType.java:167-171).
 */
const ROLL_MODIFIER: Partial<Record<UnitMarketType, number>> = {
  [UnitMarketType.OPEN]: 0,
  [UnitMarketType.MERCENARY]: 0,
  [UnitMarketType.EMPLOYER]: -1,
};

/**
 * `marketQuality` is the market's own grade, which every offer keeps unless the
 * setting is on (MekHQ e7adc2c6f UnitMarketType.java:172-178). Turned on, the open, mercenary and employer
 * markets roll 2d6 with their modifier, two numbers to a grade from A and 12
 * alone for F (MekHQ e7adc2c6f Unit.java:9605-9615). The dice come from
 * `rollKey`, apart from the market's own stream.
 */
export function offerQuality(
  campaign: ICampaign,
  rollKey: string,
  marketType: UnitMarketType,
  marketQuality: string,
): string {
  const { randomUnitQuality } = campaign.options;
  const modifier = ROLL_MODIFIER[marketType];
  if (!randomUnitQuality || modifier === undefined) return marketQuality;
  const random = createKeyedRandom(campaign, `unit-quality:${rollKey}`);
  const roll = Math.min(12, Math.max(2, roll2d6(random) + modifier));
  return itemAt(QUALITY_ORDER, Math.floor((roll - 2) / 2));
}
