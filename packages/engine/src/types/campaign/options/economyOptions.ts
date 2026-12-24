/**
 * Prices, buying and upkeep. Meaning and default of each are MekHQ's
 * (e7adc2c6f campaignOptions/CampaignOption.java, lines in the comments)
 * unless it says otherwise.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import type { ICampaignOptionMeta } from './campaignOptionMeta';

import { defaults, OptionGroupId } from './campaignOptionMeta';

type Limits = Pick<ICampaignOptionMeta, 'min' | 'max' | 'step'>;

const number = (
  key: keyof ICampaignOptions,
  label: string,
  description: string,
  limits: Limits,
): ICampaignOptionMeta => ({
  key,
  group: OptionGroupId.Financial,
  label,
  description,
  type: 'number',
  ...limits,
  defaultValue: defaults[key],
});

const toggle = (
  key: keyof ICampaignOptions,
  label: string,
  description: string,
): ICampaignOptionMeta => ({
  key,
  group: OptionGroupId.Financial,
  label,
  description,
  type: 'boolean',
  defaultValue: defaults[key],
});

const TIMES: Limits = { min: 0, max: 100, step: 0.1 };
const SHARE: Limits = { min: 0, max: 10, step: 0.01 };
const PENALTY: Limits = { min: 0, max: 12, step: 1 };

const ECONOMY: readonly ICampaignOptionMeta[] = [
  // 849-860. The group price table shows these six as its first rows.
  number(
    'innerSphereUnitPriceMultiplier',
    'Inner Sphere Unit Price',
    'Multiplies the price of every Inner Sphere unit. 1 is normal.',
    TIMES,
  ),
  number(
    'clanUnitPriceMultiplier',
    'Clan Unit Price',
    'Multiplies the price of every Clan unit. 1 is normal.',
    TIMES,
  ),
  number(
    'mixedTechUnitPriceMultiplier',
    'Mixed Technology Unit Price',
    'Multiplies the price of every unit that mixes both technologies. 1 is normal.',
    TIMES,
  ),
  number(
    'innerSpherePartPriceMultiplier',
    'Inner Sphere Part Price',
    'Multiplies the price of every Inner Sphere part. 1 is normal.',
    TIMES,
  ),
  number(
    'clanPartPriceMultiplier',
    'Clan Part Price',
    'Multiplies the price of every Clan part. 1 is normal.',
    TIMES,
  ),
  number(
    'commonPartPriceMultiplier',
    'Common Part Price',
    'Multiplies the price of every part both sides make. 1 is normal.',
    TIMES,
  ),
  // Ours.
  number(
    'mixedTechPartPriceMultiplier',
    'Parts For Mixed Technology Units',
    'Multiplies the price of every part bought for a mixed technology unit once more. 1 is normal.',
    TIMES,
  ),
  // 1213; the six numbers are CampaignOptions.java:211.
  ...(['A', 'B', 'C', 'D', 'E', 'F'] as const).map((quality) =>
    number(
      `usedPriceQuality${quality}`,
      `Used Price, Quality ${quality}`,
      quality === 'A'
        ? 'What something of the worst quality sells for, as a share of its new price.'
        : quality === 'F'
          ? 'What something of the best quality sells for, as a share of its new price.'
          : `What something of quality ${quality} sells for, as a share of its new price.`,
      SHARE,
    ),
  ),
  // 863.
  number(
    'unrepairablePartsValueMultiplier',
    'Unrepairable Price',
    'Something nobody can repair sells for this share of its used price.',
    SHARE,
  ),
  // 865.
  number(
    'cancelledOrderRefundMultiplier',
    'Refund On Cancelled Orders',
    'The share of the price that comes back when an order is cancelled.',
    { min: 0, max: 1, step: 0.05 },
  ),
  // 295.
  toggle(
    'allowInnerSpherePurchases',
    'Allow Inner Sphere Equipment',
    'Inner Sphere parts can be ordered and Inner Sphere units are offered.',
  ),
  // 250-254.
  number(
    'clanAcquisitionPenalty',
    'Penalty For Clan Orders',
    'Makes every Clan part this much harder to find.',
    PENALTY,
  ),
  number(
    'innerSphereAcquisitionPenalty',
    'Penalty For Inner Sphere Orders',
    'Makes every Inner Sphere part this much harder to find.',
    PENALTY,
  ),
  number(
    'maxAcquisitions',
    'Most Searches A Day',
    'How many orders one person can look for in a day. 0 means no limit.',
    { min: 0, max: 100, step: 1 },
  ),
  // 280-284.
  toggle(
    'noClanPartsFromInnerSphere',
    'No Clan Parts From Inner Sphere Planets',
    'Clan parts cannot be found on a planet that no Clan holds.',
  ),
  number(
    'clanPartsFromInnerSpherePenalty',
    'Penalty For Clan Parts There',
    'How much harder Clan parts are to find on a planet that no Clan holds.',
    PENALTY,
  ),
  // SELL_UNITS and SELL_PARTS; on by default here, as the game always sold.
  toggle('sellUnits', 'Sell Units', 'Units can be sold for money.'),
  toggle('sellParts', 'Sell Parts', 'Parts in stores can be sold for money.'),
  // 1195 has a switch for the share; the flat charge is ours.
  {
    key: 'maintenanceCostMethod',
    group: OptionGroupId.Financial,
    label: 'Maintenance Cost Method',
    description:
      'What the maintenance of one unit costs. A unit of unknown kind or price costs 100 C-bills a day.',
    type: 'enum',
    enumValues: ['flat', 'byUnit', 'byPrice'],
    defaultValue: defaults.maintenanceCostMethod,
  },
  // 93-100.
  toggle(
    'maintenanceOnContract',
    'Maintenance On Contract',
    'Units are checked and paid for while the force is on a contract.',
  ),
  toggle(
    'maintenanceOffContract',
    'Maintenance Off Contract',
    'Units are checked and paid for while the force has no contract.',
  ),
  toggle(
    'maintenanceInTransit',
    'Maintenance In Transit',
    'Units are checked and paid for while the force travels.',
  ),
  number(
    'combatMaintenanceCostMultiplier',
    'Maintenance Cost On Contract',
    'Maintenance comes four times as often while a combat contract runs. At 0.25 it costs the same as on other days, at 1 four times as much.',
    SHARE,
  ),
  number(
    'transitMaintenanceCostMultiplier',
    'Maintenance Cost In Transit',
    'Multiplies what maintenance costs while the force travels.',
    SHARE,
  ),
  number(
    'unitMarketRarityModifier',
    'Units On Offer',
    'Adds to how many units each market has every month. Below 0 there are fewer.',
    { min: -10, max: 10, step: 1 },
  ),
];

export const ECONOMY_OPTIONS: Record<string, ICampaignOptionMeta> =
  Object.fromEntries(ECONOMY.map((one) => [one.key, one]));
