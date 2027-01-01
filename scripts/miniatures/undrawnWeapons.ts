/**
 * The picker names the guns it can show. Some nonempty combat rosters
 * consist of targeting equipment without a weapon model. Keep this display
 * list separate from the empty rosters used for battle disclosure.
 * @spec docs/miniature-weapon-mounts.md
 *
 *   node --import tsx scripts/miniatures/undrawnWeapons.ts [--check]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import type {
  IMiniatureBody,
  IMiniaturePack,
} from '@/components/gameplay/miniatureAssets/pack';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';

import { stockMounts } from './mounts/checks';

const file = 'src/components/gameplay/miniatureAssets/undrawnWeapons.json';

export async function undrawnWeaponIds(
  bodies: readonly IMiniatureBody[],
): Promise<string[]> {
  const ids: string[] = [];
  for (const body of bodies) {
    for (const id of body.variantIds) {
      if (body.emptyRosterIds?.includes(id)) continue;
      const mounts = await stockMounts(id);
      if (!mounts.some(weaponModuleStyle)) ids.push(id);
    }
  }
  return ids.sort();
}

async function main() {
  const { values } = parseArgs({ options: { check: { type: 'boolean' } } });
  const pack: IMiniaturePack = JSON.parse(
    readFileSync('public/miniatures/manifest.json', 'utf8'),
  );
  const ids = await undrawnWeaponIds(pack.bodies);
  const text = JSON.stringify(ids, null, 2) + '\n';
  if (!values.check) writeFileSync(file, text);
  else if (readFileSync(file, 'utf8') !== text) throw Error(file + ' is stale');
  process.stdout.write(
    (values.check ? 'Verified ' : 'Wrote ') +
      file +
      ' (' +
      ids.length +
      ' designs)\n',
  );
}

if (require.main === module) void main();
