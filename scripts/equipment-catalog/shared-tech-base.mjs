/**
 * Gives the catalog items that both technologies may use the tech base `BOTH`.
 *
 * `shared-tech-base.json` lists each item with its Java names and its old and new
 * value; MegaMek 48fcb2f64 gives every one `TechBase.ALL`. `introductionYear` is
 * `getIntroductionDate(false)`: the prototype date, else the production date, else
 * the common date, five years earlier when it is approximate
 * (TechAdvancement.java:691-699,720-735). Where `getIntroductionDate(true)` differs,
 * the row also has the Clans' year, or `null` for the rocket launchers, which have no
 * Clan date at all (RocketLauncher10.java:92) and so never fail a Clan design's
 * check. The verifier compares a unit with the date of its own side
 * (TestEntity.java:1500-1503).
 * The script writes `techBase` and the two years in the listed items, and their
 * copies and checksums in `baseline.json`, and nothing else. A second run changes
 * nothing.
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
function correct(
  text,
  { file, id, from, to, introductionYear, clanIntroductionYear },
) {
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
    const years =
      /^ {6}"introductionYear": \d+(?:,\n {6}"clanIntroductionYear": (?:\d+|null))?/m;
    assert(years.test(part), `${file} ${id} has no introduction year`);
    const clan =
      clanIntroductionYear !== undefined
        ? `,\n      "clanIntroductionYear": ${clanIntroductionYear}`
        : '';
    return part
      .replace(field, `      "techBase": "${to}"`)
      .replace(years, `      "introductionYear": ${introductionYear}${clan}`);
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
