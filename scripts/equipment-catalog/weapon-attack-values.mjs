/* Maps pinned MegaMek attack values to catalog weapons; never writes catalogs. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { mapFlags, readWeaponCatalog } from './weapon-bv-flags.mjs';

const REVISION = '48fcb2f64a1b3f2d575707ce5653dad64927b587';
/** Catalog weapons whose name fits two MegaMek weapons, or none. */
const PINNED = {
  'arrow-iv-launcher': 'ISArrowIV',
  'clan-arrow-iv-launcher': 'CLArrowIV',
  'enhanced-er-ppc': 'CLEnhancedPPC',
  'er-ppc': 'ISERPPC',
  'long-tom': 'LongTomCannon',
  'streak-srm-2': 'ISStreakSRM2',
};
const pack = (row) =>
  [...row.values, ...row.artemis, row.munitions].join('/').replace(/\/$/, '');

/** The generated table, and the catalog weapons without one certain fact. */
export function generate(input, catalog) {
  if (input.revision !== REVISION || !input.weapons)
    throw Error('Expected the pinned attack value envelope');
  const { canonical, unmapped } = mapFlags(input.weapons, catalog, pack);
  for (const [id, javaClass] of Object.entries(PINNED))
    if (input.weapons[javaClass])
      canonical.set(id, pack(input.weapons[javaClass]));
  const packed = [...canonical]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, value]) => `${id}:${value}`)
    .join(' ');
  const source = `// Generated from MegaMek 48fcb2f64 WeaponType attack values; regenerate with
// scripts/equipment-catalog/weapon-attack-values.mjs <pinned-facts.json> <output.ts>.
// Short/medium/long/extreme, what Artemis IV/V/prototype add, munition family.
export const WEAPON_ATTACK_VALUES =
  '${packed}';
`;
  return { source, unmapped: unmapped.filter(({ id }) => !canonical.has(id)) };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output)
    throw Error('Expected pinned facts JSON and output TS paths');
  const result = generate(
    JSON.parse(fs.readFileSync(input)),
    readWeaponCatalog(),
  );
  fs.writeFileSync(output, result.source);
  console.log(JSON.stringify(result.unmapped));
}
