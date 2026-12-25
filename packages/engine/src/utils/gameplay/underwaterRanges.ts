/**
 * How far a gun shoots under water: short, medium, long and extreme (MegaMek
 * 48fcb2f64, the `waterShortRange` and so on of each class under
 * `common/weapons`). By weapon, as some of one reach on land differ here. A
 * gun missing from the table, such as a flamer, any with shells and any with
 * missiles, does not fire under water. Torpedoes keep their own ranges.
 */
type WaterRanges = readonly [number, number, number, number];

/** By the id of the weapon in the catalog. */
const GUNS: readonly (readonly [WaterRanges, readonly string[]])[] = [
  [
    [1, 2, 2, 2],
    [
      'clan-er-micro-laser',
      'clan-micro-pulse-laser',
      'clan-small-chemical-laser',
      'clbaermicrolaser-registry',
      'clbaheavysmalllaser-registry',
      'clbamicropulselaser-registry',
      'clbasmall-laser-registry',
      'improved-heavy-small-laser',
      'improved-small-laser',
      'isbasmalllaser-registry',
      'isbasmallpulselaser-registry',
      'issmallpulselaserprototype-registry',
      'primitive-prototype-small-laser-registry',
      'small-heavy-laser',
      'small-laser',
      'small-pulse-laser',
      'small-re-engineered-laser',
    ],
  ],
  [
    [1, 2, 3, 4],
    [
      'basmallvsplaser',
      'clersmalllaserprototype-registry',
      'er-small-laser',
      'isbaersmalllaser-registry',
      'small-vsp-laser',
      'small-x-pulse-laser',
    ],
  ],
  [
    [1, 2, 4, 6],
    [
      'clan-er-small-laser',
      'clan-er-small-pulse-laser',
      'clan-small-pulse-laser',
      'clbaersmalllaser-registry',
      'clbaersmallpulselaser-registry',
      'clbasmallpulselaser-registry',
    ],
  ],
  [
    [2, 3, 4, 6],
    [
      'isbamediumpulselaser-registry',
      'ismediumpulselaserprototype-registry',
      'ismediumpulselaserrecovered-registry',
      'medium-pulse-laser',
    ],
  ],
  [[1, 3, 5, 7], ['isbasupportppc-registry']],
  [
    [1, 3, 6, 9],
    ['isbamediumvsplaser-registry', 'medium-vsp-laser'],
  ],
  [
    [2, 4, 6, 8],
    [
      'clan-medium-chemical-laser',
      'improved-heavy-medium-laser',
      'improved-medium-laser',
      'isbamediumlaser-registry',
      'light-blazer-registry',
      'medium-heavy-laser',
      'medium-laser',
      'medium-re-engineered-laser',
      'medium-x-pulse-laser',
      'primitive-prototype-medium-laser-registry',
    ],
  ],
  [
    [2, 5, 7, 10],
    [
      'improvedlargepulselaser-registry',
      'islargepulselaserprototype-registry',
      'large-pulse-laser',
    ],
  ],
  [
    [3, 5, 8, 12],
    [
      'baclermediumpulselaser-registry',
      'clan-medium-pulse-laser',
      'clbamediumpulselaser-registry',
      'clermediumlaserprototype-registry',
      'er-medium-laser',
      'isbaermediumlaser-registry',
    ],
  ],
  [[2, 5, 9, 13], ['large-vsp-laser']],
  [
    [3, 6, 9, 12],
    [
      'blazer-cannon',
      'bombast-laser',
      'clan-er-medium-pulse-laser',
      'clan-large-chemical-laser',
      'improved-heavy-large-laser',
      'improved-large-laser',
      'large-heavy-laser',
      'large-laser',
      'large-re-engineered-laser',
      'large-x-pulse-laser',
      'primitive-prototype-large-laser-registry',
    ],
  ],
  [[6, 8, 9, 13], ['snub-nose-ppc']],
  [
    [3, 7, 10, 15],
    ['clan-er-medium-laser', 'clbaermediumlaser-registry'],
  ],
  [[4, 7, 10, 14], ['centurion-weapon-system-registry']],
  [
    [4, 7, 10, 15],
    ['heavy-ppc', 'light-ppc', 'ppc', 'primitive-prototype-ppc-registry'],
  ],
  [
    [3, 9, 12, 18],
    ['er-large-laser', 'iserlargelaserprototype-registry'],
  ],
  [[4, 10, 14, 21], ['clan-large-pulse-laser']],
  [
    [4, 10, 16, 24],
    [
      'clan-er-large-pulse-laser',
      'clan-er-ppc',
      'clwerppc-registry',
      'enhanced-er-ppc',
      'er-ppc',
    ],
  ],
  [[5, 10, 16, 24], ['clan-er-large-laser']],
  [[5, 10, 18, 27], ['isrischyperlaser-registry']],
];

const RANGES: ReadonlyMap<string, WaterRanges> = new Map(
  GUNS.flatMap(([ranges, ids]) => ids.map((id) => [id, ranges] as const)),
);

/** The ranges of a gun under water; undefined for one that is silent there. */
export const underwaterRanges = (
  catalogId: string | undefined,
): WaterRanges | undefined =>
  catalogId === undefined ? undefined : RANGES.get(catalogId);
