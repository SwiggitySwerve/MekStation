import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parseSources, revision } from './availability/sources.mjs';
import { factsOf } from './part-technology.mjs';

const sources = {
  'equipment/MiscType.java': `
    public static MiscType createCase() {
      misc.name = "CASE";
      misc.techAdvancement.setTechBase(TechBase.ALL)
        .setISAdvancement(2452, 2476, DATE_NONE, 2840, 3036)
        .setISApproximate(false, false, false, true, true)
        .setClanAdvancement(DATE_NONE, 2825, 2850)
        .setAvailability(AvailabilityValue.C, AvailabilityValue.F_STAR,
              AvailabilityValue.D, AvailabilityValue.C);
      return misc;
    }

    public static MiscType createNext() {
      misc.name = "Next";
      misc.techAdvancement.setTechBase(TechBase.IS)
        .setAvailability(AvailabilityValue.A, AvailabilityValue.A, AvailabilityValue.A, AvailabilityValue.A)
        .setStaticTechLevel(SimpleTechLevel.UNOFFICIAL);
      return misc;
    }`,
};

test('reads tech base, codes, level and years, with the margin', () => {
  const [first, next] = parseSources(sources);
  assert.deepEqual(factsOf(first, sources), [
    'A',
    'C*DC',
    1, // no level set: Standard
    ...[2452, 2476, 0], // Inner Sphere prototype, production, common
    ...[0, 2825, 2850], // Clan
    ...[2845, 3031],
    ...[0, 0],
  ]);
  assert.equal(factsOf(next, sources)[2], 4);
});

test('the committed table is of the pinned revision and rates every part', () => {
  const table = JSON.parse(
    readFileSync(
      new URL(
        '../../packages/play/src/lib/campaign/acquisition/partTechnology.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  assert.ok(table.source.includes(revision));
  for (const row of [
    ...Object.values(table.parts),
    ...Object.values(table.ammunition),
  ])
    assert.match(row[1], /^[A-FX*]{4}$/);
});
