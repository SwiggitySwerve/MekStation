/**
 * Gives the catalog items that both technologies may use the tech base `BOTH`.
 *
 * `shared-tech-base.json` lists each item with its Java names and its old and new
 * value; MegaMek 48fcb2f64 gives every one `TechBase.ALL`. Where the Clans had the
 * item before the listed year, the row also has their year (`setClanAdvancement`).
 * The script writes `techBase` and `clanIntroductionYear` in the listed items, and
 * their copies and checksums in `baseline.json`, and nothing else. A second run
 * changes nothing.
 *
 *   node scripts/equipment-catalog/shared-tech-base.mjs
 *   npx oxfmt scripts/equipment-catalog/baseline.json
 */
import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const read = (url) => JSON.parse(readFileSync(url, 'utf8'));
const catalog = new URL(
  '../../public/data/equipment/official/',
  import.meta.url,
);
const baselineUrl = new URL('./baseline.json', import.meta.url);
const corrections = read(new URL('./shared-tech-base.json', import.meta.url));
const baseline = read(baselineUrl);

/** Changes the fields in the text of a file, so that no other byte moves. */
function correct(text, { file, id, from, to, clanIntroductionYear }) {
  let count = 0;
  const parts = text.split(/(?=^ {6}"id": )/m).map((part) => {
    if (!part.startsWith(`      "id": ${JSON.stringify(id)},`)) return part;
    count += 1;
    const field = /^ {6}"techBase": "(\w+)"/m;
    const value = field.exec(part)?.[1];
    assert(
      value === from || value === to,
      `${file} ${id} has an unexpected tech base ${value}`,
    );
    const shared = part
      .replace(field, `      "techBase": "${to}"`)
      .replace(/^ {6}"clanIntroductionYear": \d+,\n/m, '');
    if (!clanIntroductionYear) return shared;
    const year = /^ {6}"introductionYear": \d+,\n/m;
    assert(year.test(shared), `${file} ${id} has no introduction year`);
    return shared.replace(
      year,
      (line) =>
        `${line}      "clanIntroductionYear": ${clanIntroductionYear},\n`,
    );
  });
  assert(count > 0, `${file} does not hold ${id}`);
  return parts.join('');
}

for (const [file, rows] of Map.groupBy(corrections, (row) => row.file)) {
  const url = new URL(file, catalog);
  const text = rows.reduce(correct, readFileSync(url, 'utf8'));
  writeFileSync(url, text);
  const { items } = JSON.parse(text);
  const changed = new Set(rows.map((row) => row.id));
  for (const guard of baseline) {
    if (guard.file !== file || !changed.has(guard.id)) continue;
    guard.item = items[guard.index];
    assert.equal(guard.item.id, guard.id);
    guard.sha256 = hash('sha256', JSON.stringify(guard.item));
  }
}
writeFileSync(baselineUrl, `${JSON.stringify(baseline, null, 2)}\n`);
