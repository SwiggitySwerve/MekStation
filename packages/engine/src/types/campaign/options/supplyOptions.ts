/**
 * Who looks for parts and where, and the upkeep of units. Meaning and default
 * are MekHQ's (e7adc2c6f campaignOptions/CampaignOption.java, lines in the
 * comments).
 */
import { byKey, number, oneOf, toggle } from './optionMetaBuilders';
import { PLANET_RATINGS } from './planetRatings';

export const SUPPLY_OPTIONS = byKey([
  // 226-232.
  oneOf(
    'partSearchSkill',
    'Who Looks For Parts',
    'The skill that counts on the roll to find a part. The better the person, the better the odds. Without anyone who has the skill nothing is found.',
    ['anyTech', 'administration', 'negotiation', 'nobody'],
  ),
  oneOf(
    'partSearchPeople',
    'Who May Look',
    'Which people may do the searching.',
    ['support', 'everyone', 'administrators'],
  ),
  // 224.
  number(
    'partSearchWaitDays',
    'Days Between Searches',
    'How many days pass before a part that was not found is looked for again.',
    { min: 0, max: 365, step: 1 },
  ),
  // 290.
  toggle(
    'noExtinctParts',
    'No Extinct Parts',
    'Parts nobody makes any more in the current year cannot be found.',
  ),
  // 304.
  toggle(
    'factionIntroductionYears',
    'Introduction Years By Faction',
    'A faction that did not develop a part itself gets it years later, and gets a lost part back later. This counts for Limit Parts By Year and No Extinct Parts.',
  ),
  // 302.
  toggle(
    'variableTechLevel',
    'Technology Level Follows The Year',
    'A part counts as experimental or advanced until the year it came into common use.',
  ),
  // 274-286.
  number(
    'partSearchJumps',
    'Jumps To Search',
    'Parts are also looked for on planets up to this many jumps away. They take longer to arrive. 0 looks only where the force is.',
    { min: 0, max: 5, step: 1 },
  ),
  toggle(
    'noClanTradeWithOthers',
    'Clans And Others Do Not Trade',
    'A Clan force finds nothing on planets no Clan holds, and other forces find nothing on Clan planets.',
  ),
  toggle(
    'reportEveryPlanetSearched',
    'Report Every Planet Searched',
    'The day report lists each planet a part was looked for on, with the roll it needed.',
  ),
  // 1221-1225.
  ...PLANET_RATINGS.map(({ id, label }) =>
    number(
      `partSearch${id}`,
      `Planets With ${label}`,
      'Added to what a part search needs there. Below 0 parts are easier to find.',
      { min: -20, max: 20, step: 1 },
    ),
  ),
  // 1189.
  toggle(
    'compatibleAmmunition',
    'Use Compatible Ammunition',
    'A reload that lacks its own ammunition takes other ammunition from the stores that fits the weapon.',
  ),
  // 270.
  toggle(
    'holdDeliveriesInTransit',
    'No Deliveries While Traveling',
    'Parts and units that would arrive during a journey arrive when the force does.',
  ),
  // 113.
  toggle(
    'techniciansMaintainInfantry',
    'Maintain Conventional Infantry',
    'Conventional infantry needs maintenance and costs money for it. Turned off, soldiers look after their own gear. Battle armor always needs it.',
  ),
  // 117.
  number(
    'defaultMaintenanceTime',
    'Maintenance Time',
    'Each step above 1 gives a maintenance check another hour of work and makes it 1 easier.',
    { min: 1, max: 4, step: 1 },
  ),
  // 298.
  toggle(
    'publishedRefitsOnly',
    'Published Refits Only',
    'A refit can only be ordered when the finished unit matches a published design of the same chassis and weight.',
  ),
  // 799-803.
  toggle(
    'usePlanetaryCostReductions',
    'Cheaper Planets',
    'Refits cost half on a planet with a standard or great hiring hall, and three quarters on one with a minor hall.',
  ),
  toggle(
    'planetaryCostReductionsOnContract',
    'Cheaper Planets On Contract',
    'Refits are also cheaper while a contract runs.',
  ),
  toggle(
    'planetaryCostReductionsForMaintenance',
    'Cheaper Maintenance Too',
    'Maintenance is cheaper on the same planets, but never while a contract runs.',
  ),
  // 103-111.
  number(
    'maintenanceCheckModifier',
    'Maintenance Check Modifier',
    'Added to what every maintenance check needs. Below 0 the checks are easier.',
    { min: -10, max: 10, step: 1 },
  ),
  toggle(
    'maintenanceByQuality',
    'Quality Changes Checks',
    'Good quality makes a maintenance check easier, bad quality makes it harder.',
  ),
  toggle(
    'gentleMaintenanceDamage',
    'Less Damage From Failed Checks',
    'A badly failed maintenance check damages only units of quality A, the worst.',
  ),
  // MekHQ's USE_PLANETARY_MODIFIERS, as it bears on work (planetWork.ts).
  {
    ...toggle(
      'planetAffectsRepairs',
      'Planet Affects Repairs',
      'Heavy or light gravity makes repairs slower and maintenance checks harder. So do bad air, vacuum and extreme heat or cold at a field or improvised repair site.',
    ),
    // Absent in the defaults, which a save without it reads.
    defaultValue: false,
  },
  // 180.
  toggle(
    'useEraMods',
    'Use Era Modifiers',
    "The faction's number for the era is added to maintenance checks and refit rolls, and a House Command that is not Capellan uses the one Davion, Kurita, Marik and Steiner share.",
  ),
  // 115 and 107.
  toggle(
    'logMaintenance',
    'Report Every Maintenance Check',
    'The day report lists each check with its roll and what changed it, not only the ones that matter.',
  ),
  toggle(
    'qualityNamesReversed',
    'Quality A Is Best',
    'Turns the letters around, so that A stands for the best quality and F for the worst.',
  ),
  // 109 and 1021.
  toggle(
    'randomUnitQuality',
    'Units Of Different Quality',
    'The quality of each unit a market offers is rolled. Turned off, every market sells the one quality it is known for.',
  ),
  toggle(
    'reportMarketRestock',
    'Report New Units On Offer',
    'The day report says when the unit market has new units.',
  ),
]);
