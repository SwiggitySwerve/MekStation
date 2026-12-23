/**
 * The 'Mechs the unit market sells: well known Inner Sphere designs, each from
 * the year it was introduced. MekHQ rolls a faction's own unit table instead;
 * the game has none. `baseCost` is what `calculateMechCost` gives, written down
 * because a campaign day cannot load unit files; a test compares every row.
 */
export interface IUnitMarketDesign {
  /** Canonical unit id. */
  readonly id: string;
  readonly name: string;
  readonly variant: string;
  readonly year: number;
  readonly baseCost: number;
}

const design = (
  id: string,
  chassis: string,
  variant: string,
  year: number,
  baseCost: number,
): IUnitMarketDesign => ({
  id,
  name: `${chassis} ${variant}`,
  variant,
  year,
  baseCost,
});

export const UNIT_MARKET_DESIGNS: readonly IUnitMarketDesign[] = [
  design('locust-lct-1v', 'Locust', 'LCT-1V', 2499, 1512400),
  design('wasp-wsp-1a', 'Wasp', 'WSP-1A', 2471, 1646640),
  design('stinger-stg-3r', 'Stinger', 'STG-3R', 2479, 1615440),
  design('commando-com-2d', 'Commando', 'COM-2D', 2486, 1891250),
  design('javelin-jvn-10n', 'Javelin', 'JVN-10N', 2751, 2400840),
  design('spider-sdr-5v', 'Spider', 'SDR-5V', 2650, 2984540),
  design('valkyrie-vlk-qa', 'Valkyrie', 'VLK-QA', 2787, 2205320),
  design('firestarter-fs9-h', 'Firestarter', 'FS9-H', 2703, 3046950),
  design('panther-pnt-9r', 'Panther', 'PNT-9R', 2759, 2485710),
  design('jenner-jr7-d', 'Jenner', 'JR7-D', 2785, 3198375),
  design('assassin-asn-21', 'Assassin', 'ASN-21', 2676, 3765813.34),
  design('cicada-cda-2a', 'Cicada', 'CDA-2A', 2740, 3705216.67),
  design('whitworth-wth-1', 'Whitworth', 'WTH-1', 2689, 2912933.34),
  design('vindicator-vnd-1r', 'Vindicator', 'VND-1R', 2826, 3181082.5),
  design('blackjack-bj-1', 'Blackjack', 'BJ-1', 2757, 3147225),
  design('phoenix-hawk-pxh-1', 'Phoenix Hawk', 'PXH-1', 2568, 4067540),
  design('hunchback-hbk-4g', 'Hunchback', 'HBK-4G', 2572, 3467875),
  design('centurion-cn9-a', 'Centurion', 'CN9-A', 2801, 3491500),
  design('enforcer-enf-4r', 'Enforcer', 'ENF-4R', 2777, 3536875),
  design('trebuchet-tbt-5n', 'Trebuchet', 'TBT-5N', 2799, 4293500),
  design('griffin-grf-1n', 'Griffin', 'GRF-1N', 2492, 4957106.67),
  design('shadow-hawk-shd-2h', 'Shadow Hawk', 'SHD-2H', 2550, 4539381.67),
  design('wolverine-wvr-6r', 'Wolverine', 'WVR-6R', 2575, 4827681.67),
  design('dervish-dv-6m', 'Dervish', 'DV-6M', 2570, 4989966.67),
  design('dragon-drg-1n', 'Dragon', 'DRG-1N', 2754, 5044480),
  design('rifleman-rfl-3n', 'Rifleman', 'RFL-3N', 2770, 4860000),
  design('crusader-crd-3r', 'Crusader', 'CRD-3R', 2752, 5686010),
  design('thunderbolt-tdr-5s', 'Thunderbolt', 'TDR-5S', 2505, 5413760),
  design('catapult-cplt-c1', 'Catapult', 'CPLT-C1', 2561, 5790125),
  design('jagermech-jm6-s', 'JagerMech', 'JM6-S', 2774, 5232425),
  design('archer-arc-2r', 'Archer', 'ARC-2R', 2474, 6384973.34),
  design('warhammer-whm-6r', 'Warhammer', 'WHM-6R', 2515, 6070983.34),
  design('marauder-mad-3r', 'Marauder', 'MAD-3R', 2819, 6635125),
  design('orion-on1-k', 'Orion', 'ON1-K', 2525, 6674500),
  design('awesome-aws-8q', 'Awesome', 'AWS-8Q', 2665, 6598170),
  design('victor-vtr-9b', 'Victor', 'VTR-9B', 2510, 8044320),
  design('zeus-zeu-6s', 'Zeus', 'ZEU-6S', 2898, 7617900),
  design('battlemaster-blr-1g', 'BattleMaster', 'BLR-1G', 2633, 8501243.34),
  design('stalker-stk-3f', 'Stalker', 'STK-3F', 2594, 7463825),
  design('atlas-as7-d', 'Atlas', 'AS7-D', 2755, 9626000),
];
