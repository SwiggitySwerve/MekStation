/**
 * Prices, buying and upkeep. Meaning and default of each are MekHQ's
 * (e7adc2c6f campaignOptions/CampaignOption.java, lines in the comments)
 * unless it says otherwise.
 */
import type { ICampaignOptionMeta } from './campaignOptionMeta';

import { defaults } from './campaignOptionMeta';
import { byKey, type Limits, number, toggle } from './optionMetaBuilders';

const TIMES: Limits = { min: 0, max: 100, step: 0.1 };
const SHARE: Limits = { min: 0, max: 10, step: 0.01 };
const PENALTY: Limits = { min: 0, max: 12, step: 1 };

const STOCK: Limits = { min: 0, max: 1000, step: 5 };

const ECONOMY: readonly ICampaignOptionMeta[] = [
  // 238-263. Equipment kits and bombs have no part here.
  ...(
    [
      ['Armor', 'Armor', 'armor points'],
      ['Ammunition', 'Ammunition', 'rounds'],
      ['HeatSink', 'Heat Sinks', 'heat sinks'],
      ['Weapon', 'Weapons', 'weapons'],
      ['JumpJet', 'Jump Jets', 'jump jets'],
      ['Actuator', 'Actuators', 'actuators'],
      [
        'HeadComponent',
        'Head Components',
        'cockpits, sensors and life support',
      ],
      ['Engine', 'Engines', 'engines'],
      ['Gyro', 'Gyros', 'gyros'],
      ['MekHead', "'Mech Heads", "structure points of 'Mech heads"],
      [
        'MekLocation',
        "Other 'Mech Locations",
        "structure points of 'Mech arms, legs and side torsos",
      ],
      [
        'NonRepairableLocation',
        'Center Torsos And Vehicles',
        'structure points of center torsos and vehicles',
      ],
      ['Other', 'Other Equipment', 'other equipment'],
    ] as const
  ).map(([kind, label, parts]) =>
    number(
      `restock${kind}Percent`,
      `Stock Of ${label} (%)`,
      `Spare ${parts} to keep, as a percentage of what the units have. 0 keeps none.`,
      STOCK,
    ),
  ),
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
  // 1017.
  toggle(
    'instantUnitMarketDelivery',
    'Units Arrive At Once',
    'A bought unit joins the force the same day. Turned off, it is on its way for a while first.',
  ),
  // 785, 811 and 805; on by default here, as the game always charged.
  toggle('payForUnits', 'Pay For Units', 'Buying a unit costs money.'),
  toggle('payForRecruitment', 'Pay For Hiring', 'Hiring a person costs money.'),
  toggle('payForTransport', 'Pay For Travel', 'A journey costs money.'),
  // One switch for TransportCostCalculations.java and the employer's transport
  // pay; MekHQ has none for either.
  toggle(
    'realJourneyCosts',
    'Real Journey Costs',
    'A journey costs what the ships for all units and people cost, often millions. In return, an employer pays for each jump when you sign, by the transport terms. Contracts offered before you turn this on keep the old price.',
  ),
  // 917-925.
  number(
    'contractBasePayMultiplier',
    'Contract Pay',
    'Multiplies the base pay of every new contract offer. 1 is normal.',
    SHARE,
  ),
  number(
    'contractSupportMultiplier',
    'Contract Repair Support',
    'Multiplies the share of repair parts the employer pays. 1 is normal.',
    SHARE,
  ),
  number(
    'contractBattleLossMultiplier',
    'Contract Battle Loss Pay',
    'Multiplies the share of battle losses the employer pays. 1 is normal.',
    SHARE,
  ),
  number(
    'contractTransportMultiplier',
    'Contract Transport Pay',
    'Multiplies the share of travel costs the employer pays. 1 is normal.',
    SHARE,
  ),
  number(
    'contractSalvageMultiplier',
    'Contract Salvage Rights',
    'Multiplies the share of the salvage the company keeps. 1 is normal.',
    SHARE,
  ),
  // 907.
  toggle(
    'useNonNegotiableTerms',
    'Non-Negotiable Terms',
    'Employers hold some terms of a new offer fixed, neither raised nor lowered.',
  ),
  toggle(
    'reputationInBargaining',
    'Reputation In Bargaining',
    'A good reputation pays for one or two raises on every contract, each on another term.',
  ),
  // 941.
  toggle(
    'repaySalvageOverage',
    'Repay Excess Salvage',
    'At the end of a contract, salvage you have not declined beyond your share is taken out of your funds.',
  ),
  // 1053, 1099, 1007, 1027 and 1025.
  toggle(
    'useClanSalvageClause',
    'Clan Salvage Goes To Employer',
    'Until Tukayyid, an Inner Sphere employer keeps all salvage from a Clan enemy and pays you your share in C-bills.',
  ),
  toggle(
    'restrictPartsByMission',
    'Contract Changes Part Searches',
    'While a contract runs, parts are harder to find on raids and invasions and easier on garrison duty.',
  ),
  number(
    'personnelMarketApplicantMultiplier',
    'Applicant Numbers',
    'Multiplies how many people apply to the personnel market. 1 is normal.',
    { min: 0.1, max: 10, step: 0.1 },
  ),
  // MekHQ's share of a system's population (recruitShare.ts).
  {
    ...toggle(
      'populationLimitsRecruits',
      'Population Limits Recruits',
      'Fewer people apply on a world of fewer than 7.5 million, and nobody while the company travels.',
    ),
    // Absent in the defaults, which a save without it reads.
    defaultValue: defaults.populationLimitsRecruits ?? false,
  },
  toggle(
    'variableContractLength',
    'Varied Contract Lengths',
    'A new offer runs shorter or longer than is usual for its kind. Turned off, it runs the usual time.',
  ),
  number(
    'contractSearchRadius',
    'Contract Search Radius',
    'How many light years around the company new offers are drawn from.',
    { min: 100, max: 5000, step: 50 },
  ),
  {
    ...toggle(
      'hpgStations',
      'HPG Stations',
      'Worlds with a class A or B interstellar radio station draw more important work. The better the class, the tougher the enemies.',
    ),
    // Absent in the defaults, which a save without it reads.
    defaultValue: defaults.hpgStations ?? false,
  },
];

export const ECONOMY_OPTIONS = byKey(ECONOMY);
