/**
 * Compares the price of every equipment catalog item with MegaMek's own.
 *
 *   npx tsx scripts/unit-cost/compare-equipment.ts <equipment.jsonl> [--json FILE]
 *
 * An item is matched by the MegaMek name its catalog entry cites, then by equal
 * names, then by the aliases the catalog resolves (`getEquipmentEntry`), and
 * only to MegaMek items of its own technology and kind (ammunition or not).
 * Several matches with different prices are reported, never guessed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { OTHER_PRICES, UNPRICED_ITEMS } from '@/lib/unit-cost/unpricedItems';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';

interface IMegaMekItem {
  readonly internalName: string;
  readonly name: string;
  readonly names: readonly string[];
  readonly kind: 'ammo' | 'armor' | 'misc' | 'weapon';
  readonly clan: boolean;
  readonly variable: boolean;
  readonly cost: number;
}

interface ICatalogItem {
  readonly id: string;
  readonly name: string;
  readonly techBase?: string;
  readonly costCBills?: number;
  readonly costPerTon?: number;
  readonly special?: readonly string[];
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { json: { type: 'string' } },
});
const [referenceFile] = positionals;
if (!referenceFile) throw new Error('Name the equipment.jsonl of MegaMek.');

const references = readFileSync(referenceFile, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as IMegaMekItem);

const nameKey = (name: string): string =>
  name.toLowerCase().replace(/[^a-z0-9+]+/g, '');

const byInternalName = new Map(
  references.map((one) => [one.internalName, one]),
);

/** Items keyed by each name given, in the order the lists are tried. */
function index(
  keys: (one: IMegaMekItem) => readonly string[],
): Map<string, Set<IMegaMekItem>> {
  const map = new Map<string, Set<IMegaMekItem>>();
  for (const one of references)
    for (const key of keys(one))
      map.set(key, (map.get(key) ?? new Set()).add(one));
  return map;
}

const byOwnName = index((one) => [
  nameKey(one.internalName),
  nameKey(one.name),
]);
const byAnyName = index((one) => one.names.map(nameKey));
const aliasesOf = (one: IMegaMekItem): string[] => [
  one.internalName,
  one.name,
  ...one.names,
];
const byResolvedId = index((one) =>
  aliasesOf(one).flatMap((alias) => getEquipmentEntry(alias)?.id ?? []),
);

/** The converter's table of MegaMek names to catalog ids. */
const mappings = new Map(
  Object.entries(
    JSON.parse(
      readFileSync('public/data/equipment/name-mappings.json', 'utf8'),
    ) as Record<string, unknown>,
  ),
);
const byMappedId = index((one) =>
  aliasesOf(one).flatMap((alias) => {
    const id = mappings.get(alias);
    return typeof id === 'string' ? [id] : [];
  }),
);

/**
 * Catalog ids whose MegaMek name none of the alias tables knows. One catalog
 * bin stands for every rack size, which MegaMek prices alike; the smallest is
 * named.
 */
const ALIASES: Readonly<Record<string, string>> = {
  'iatm-3': 'CLiATM3',
  'iatm-6': 'CLiATM6',
  'iatm-9': 'CLiATM9',
  'iatm-12': 'CLiATM12',
  'clan-narc': 'CLNarcBeacon',
  claws: 'ISClaw',
  'atm-standard-ammo': 'Clan Ammo ATM-3',
  'atm-er-ammo': 'Clan Ammo ATM-3 ER',
  'atm-he-ammo': 'Clan Ammo ATM-3 HE',
  'ac-2-ap-ammo': 'IS Armor-Piercing Ammo AC/2',
  'ac-5-ap-ammo': 'IS Armor-Piercing Ammo AC/5',
  'ac-2-precision-ammo': 'IS Precision Ammo AC/2',
  'lb-2-x-ammo': 'IS LB 2-X AC Ammo',
  'lb-5-x-ammo': 'IS LB 5-X AC Ammo',
  'ap-gauss-ammo': 'CLAPGaussRifle Ammo',
  'lrm-ammo': 'IS Ammo LRM-5',
  'lrm-fragmentation-ammo': 'IS Ammo LRM-5 Fragmentation',
  'lrm-thunder-ammo': 'IS Ammo LRM-5 Thunder',
  'lrm-swarm-ammo': 'IS Ammo LRM-5 Swarm',
  'mg-ammo': 'IS Ammo MG - Full',
  'mg-ammo-half': 'IS Machine Gun Ammo - Half',
  'light-mg-ammo': 'IS Light Machine Gun Ammo - Full',
  'heavy-mg-ammo': 'IS Heavy Machine Gun Ammo - Full',
  'mrm-ammo': 'IS MRM 10 Ammo',
  'narc-ammo': 'ISNarc Pods',
  'srm-ammo': 'IS Ammo SRM-2',
  'srm-inferno-ammo': 'IS Ammo SRM-2 Inferno',
  'srm-fragmentation-ammo': 'IS Ammo SRM-2 Fragmentation',
  'srm-tandem-charge-ammo': 'IS Ammo SRM-2 Tandem-Charge',
  'streak-srm-ammo': 'IS Streak SRM 2 Ammo',
  'c3-boosted-slave': 'ISC3BoostedSystemSlaveUnit',
  'compact-heat-sink': '1 Compact Heat Sink',
  'jump-jet-light': 'Jump Jet',
  'jump-jet-medium': 'Jump Jet',
  'jump-jet-heavy': 'Jump Jet',
  'improved-jump-jet-light': 'Improved Jump Jet',
  'improved-jump-jet-medium': 'Improved Jump Jet',
  'improved-jump-jet-heavy': 'Improved Jump Jet',
  'coolant-pod': 'Coolant Pod',
};

/** The MegaMek items one catalog item stands for. */
function matches(item: ICatalogItem, ammunition: boolean): IMegaMekItem[] {
  const alias = byInternalName.get(ALIASES[item.id] ?? '');
  if (alias) return [alias];
  const fits = (one: IMegaMekItem): boolean =>
    (one.kind === 'ammo') === ammunition &&
    (item.techBase === 'CLAN'
      ? one.clan
      : item.techBase === 'INNER_SPHERE'
        ? !one.clan
        : true);
  const cited = (item.special ?? []).flatMap((line) => {
    const name = line.match(
      /^https:\/\/github\.com\/MegaMek\/.*?\.java: (.+)$/,
    );
    return (name && byInternalName.get(name[1])) || [];
  });
  const named = [nameKey(item.name), nameKey(item.id)];
  const tiers = [
    cited,
    named.flatMap((key) => Array.from(byOwnName.get(key) ?? [])),
    named.flatMap((key) => Array.from(byAnyName.get(key) ?? [])),
    Array.from(byResolvedId.get(item.id) ?? []),
    Array.from(byMappedId.get(item.id) ?? []),
  ];
  for (const tier of tiers) {
    const found = Array.from(new Set(tier.filter(fits)));
    if (found.length) return found;
  }
  return [];
}

export type Outcome =
  | 'equal'
  | 'different'
  | 'missing'
  | 'zero in both'
  | 'variable'
  | 'ambiguous'
  | 'no match';

const root = 'public/data/equipment/official';
const files = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'))
  .files as Record<string, Record<string, string>>;

const rows = Object.entries(files).flatMap(([group, members]) =>
  Object.values(members).flatMap((file) =>
    (
      JSON.parse(readFileSync(join(root, file), 'utf8')).items as ICatalogItem[]
    ).map((item) => {
      const ammunition = group === 'ammunition';
      const ours = ammunition ? item.costPerTon : item.costCBills;
      const found = matches(item, ammunition);
      const prices = new Set(
        found.map((one) => (one.variable ? 'variable' : one.cost)),
      );
      const [price] = Array.from(prices);
      const outcome: Outcome = !found.length
        ? 'no match'
        : ours !== undefined && ours > 0 && prices.has(ours)
          ? 'equal'
          : prices.size > 1
            ? 'ambiguous'
            : price === 'variable'
              ? 'variable'
              : price === (ours ?? 0) && !ours
                ? 'zero in both'
                : ours === undefined
                  ? 'missing'
                  : 'different';
      return {
        file,
        id: item.id,
        name: item.name,
        ammunition,
        outcome,
        ours: ours ?? null,
        megamek: found.map((one) => ({
          name: one.internalName,
          price: one.variable ? 'variable' : one.cost,
        })),
      };
    }),
  ),
);

const show = (row: (typeof rows)[number]): string =>
  `${row.file} ${row.id}: ours ${row.ours}, MegaMek ${row.megamek
    .slice(0, 4)
    .map((one) => `${one.price} (${one.name})`)
    .join(', ')}`;

const listed = new Set(
  [...UNPRICED_ITEMS, ...OTHER_PRICES].flatMap((group) => group.ids),
);
for (const outcome of [
  'equal',
  'different',
  'missing',
  'zero in both',
  'variable',
  'ambiguous',
  'no match',
] satisfies Outcome[]) {
  const of = rows.filter((row) => row.outcome === outcome);
  console.log(`${outcome}: ${of.length}`);
  if (outcome === 'equal') continue;
  for (const row of of) if (!listed.has(row.id)) console.log(`  ${show(row)}`);
}
console.log(`items: ${rows.length}; listed with a reason: ${listed.size}`);
if (values.json) writeFileSync(values.json, JSON.stringify(rows));
