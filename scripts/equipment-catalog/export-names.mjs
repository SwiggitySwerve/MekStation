// The names MegaMek is asked about for a file export: every name in
// megamek-names.json and the display name of every catalog item without one.
//
// export-name-facts.json, beside this file, records what MegaMek reads under
// each. To record it again, compile ExportNameFacts.java against the pinned
// MegaMek, then:
//   node scripts/equipment-catalog/export-names.mjs > names.json
//   java -cp <classes>:<MegaMek jars> ExportNameFacts names.json scripts/equipment-catalog/export-name-facts.json
//   npx oxfmt scripts/equipment-catalog/export-name-facts.json
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const root = fileURLToPath(new URL('../../', import.meta.url));
const official = `${root}public/data/equipment/official/`;

const table = read(
  `${root}packages/engine/src/utils/construction/megamek-names.json`,
);

/** Records MegaMek has no item for: catalog id and display name. */
export const unknownItems = table.unknown;

/** Each catalog record with the name an export writes for it. */
export const exportedItems = globSync('**/*.json', { cwd: official })
  .map((file) => file.replaceAll('\\', '/'))
  .sort()
  .flatMap((file) =>
    (read(official + file).items ?? []).map((item) => {
      const kind = file.startsWith('ammunition/') ? 'ammunition' : 'equipment';
      const native = table[kind][item.id];
      return { kind, item, native, name: native ?? item.name };
    }),
  );

if (import.meta.main)
  process.stdout.write(
    JSON.stringify([...new Set(exportedItems.map(({ name }) => name))].sort()),
  );
