import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const corrections = read('./shared-tech-base.json');

test('every item MegaMek gives to both technologies says so', () => {
  assert(corrections.length > 0);
  const wrong = corrections.filter(({ file, id, clanIntroductionYear }) => {
    const { items } = read(`../../public/data/equipment/official/${file}`);
    const item = items.find((candidate) => candidate.id === id);
    return (
      item?.techBase !== 'BOTH' ||
      item.clanIntroductionYear !== clanIntroductionYear
    );
  });
  assert.deepEqual(wrong, []);
});
