import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parseSources, revision } from './availability/sources.mjs';
import { factsOf } from './part-technology.mjs';

const sources = {
  'enums/Faction.java': `
    IS(0, FactionAffiliation.IS, "IS", "IS"),
    FS(9, FactionAffiliation.IS, "FS", "FS"),
    FW(10, FactionAffiliation.IS, "FW", "FWL"),
    TH(17, FactionAffiliation.IS, "TH", "TH"),`,
  'equipment/MiscType.java': `
    public static MiscType createCase() {
      misc.name = "CASE";
      misc.techAdvancement.setTechBase(TechBase.ALL)
        .setISAdvancement(2452, 2476, DATE_NONE, 2840, 3036)
        .setISApproximate(false, false, false, true, true)
        .setClanAdvancement(DATE_NONE, 2825, 2850)
        .setPrototypeFactions(Faction.TH)
        .setReintroductionFactions(Faction.FW, Faction.FS)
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

test('reads tech base, codes, level, years with the margin, and factions', () => {
  const [first, next] = parseSources(sources);
  assert.deepEqual(factsOf(first, sources), [
    'A',
    'C*DC',
    1, // no level set: Standard
    ...[2452, 2476, 0], // Inner Sphere prototype, production, common
    ...[0, 2825, 2850], // Clan
    ...[2845, 3031],
    ...[0, 0],
    'TH||FWL,FS',
  ]);
  assert.equal(factsOf(next, sources)[2], 4);
  assert.equal(factsOf(next, sources).length, 13);
});

test('the committed table is of the pinned revision and rates every part', () => {
  const table = JSON.parse(
    readFileSync(
      new URL(
        '../../packages/engine/src/utils/construction/partTechnology.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  assert.ok(table.source.includes(revision));
  for (const row of [
    ...Object.values(table.parts),
    ...Object.values(table.ammunition),
    ...Object.values(table.systems),
  ])
    assert.match(row[1], /^[A-FX*]{4}$/);
});

test('every catalog record has one row and every row a record', () => {
  const catalog = new URL(
    '../../public/data/equipment/official/',
    import.meta.url,
  );
  const read = (url) => JSON.parse(readFileSync(url, 'utf8'));
  const table = read(
    new URL(
      '../../packages/engine/src/utils/construction/partTechnology.json',
      import.meta.url,
    ),
  );
  const ids = { parts: new Set(), ammunition: new Set() };
  for (const [group, files] of Object.entries(
    read(new URL('index.json', catalog)).files,
  ))
    for (const file of Object.values(files))
      for (const { id } of read(new URL(file, catalog)).items)
        ids[group === 'ammunition' ? group : 'parts'].add(id);

  // MegaMek has no such item.
  for (const id of ['improved-small-laser', 'improved-medium-laser'])
    assert.ok(ids.parts.delete(id));
  for (const kind of ['parts', 'ammunition'])
    assert.deepEqual(Object.keys(table[kind]).sort(), [...ids[kind]].sort());
});

test('the rocket launchers of battle armor have their own facts', () => {
  // MegaMek 48fcb2f64 ISBARL1.java; ISRL1 is an unofficial launcher of 2100.
  const { parts } = JSON.parse(
    readFileSync(
      new URL(
        '../../packages/engine/src/utils/construction/partTechnology.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  for (const id of ['rl1', 'rl2', 'rl3', 'rl4'])
    assert.deepEqual(parts[id].slice(0, 7), [
      'I',
      'XXBB',
      1,
      3045,
      3050,
      3052,
      0,
    ]);
});

test('systems the catalog has no record for have facts of their own', () => {
  const { systems } = JSON.parse(
    readFileSync(
      new URL(
        '../../packages/engine/src/utils/construction/partTechnology.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  // Engine.java IS_XL_TA, ArmorType.java createMekStealth, Part.java TA_GENERIC.
  assert.deepEqual(systems['engine/XL Engine (IS)'].slice(0, 6), [
    ...['I', 'DFED', 1, 2556, 2579, 3045],
  ]);
  assert.equal(systems['armor/Stealth'][1], 'XXED');
  assert.equal(systems.Sensors[1], 'CCCC');
  // MekActuator.java sets no availability, which MegaMek reads as A.
  assert.equal(systems.Actuator[1], 'AAAA');
  // MegaMek 48fcb2f64 Mek.java COCKPIT_TA has the last two entries the other
  // way round than the constants that index it; the table keeps what it gives.
  assert.equal(systems['cockpit/Tripod Industrial'][3], 3125);
  assert.equal(systems['cockpit/Superheavy Tripod Industrial'][3], 2585);
});
