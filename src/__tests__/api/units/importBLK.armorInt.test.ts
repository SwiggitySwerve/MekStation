/**
 * /api/units/import places BLK armor tokens where pinned MegaMek 48fcb2f64
 * does. Its getDataAsInt never refuses a token; the import answers 201, warns
 * about each unreadable token, and keeps every other location in place.
 * Observations: BlkArmorInt.pinned-cases.json.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import handler from '@/pages/api/units/import';
import {
  BLK_ARMOR_CASES,
  BLK_ARMOR_LENGTH_CASES,
  blkArmorCaseText,
  blkInfantryArmorText,
} from '@/services/conversion/__tests__/BlkArmorInt.test-helpers';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { getUnitRepository } from '@/services/units/UnitRepository';

import { parseImportResponse } from '../../helpers';

async function post(sourceText: string) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
  });
  req.body = { sourceFormat: 'blk', sourceText };
  await handler(req, res);
  return res;
}

async function importCase(family: string, lines: readonly string[]) {
  const res = await post(blkArmorCaseText(family, lines));
  expect(res._getStatusCode()).toBe(201);
  const body = parseImportResponse(res);
  const id = body.data?.unitId;
  if (!id) throw new Error('Expected saved custom identity');
  const record = getUnitRepository().getById(id);
  if (!record) throw new Error('Expected saved record');
  const data = JSON.parse(record.data) as Record<string, unknown>;
  return {
    armor: { armor: data.armor, armorPerTrooper: data.armorPerTrooper },
    warnings: (body.data as { warnings?: string[] }).warnings ?? [],
  };
}

function caseLines(family: string, name: string): readonly string[] {
  const c = BLK_ARMOR_CASES.find(
    (row) => row.family === family && row.case === name,
  );
  if (!c?.lines) throw new Error(`Missing case ${family} ${name}`);
  return c.lines;
}

beforeEach(() => {
  getSQLiteService({ path: ':memory:' }).initialize();
});
afterEach(() => {
  resetSQLiteService();
});

it.each(
  BLK_ARMOR_CASES.filter(
    (c) => !BLK_ARMOR_LENGTH_CASES.has(c.case) && c.case !== 'minus_mid',
  ).map((c) => [`${c.family} ${c.case}`, c] as const),
)('imports %s with armor where MegaMek places it', async (_, c) => {
  expect(c.javaOutcome).toBe('LOADED');
  if (!c.lines || !c.javaArmor) throw new Error('Expected an armor block');
  const plain = await importBLKDefinition(
    blkArmorCaseText(c.family, c.javaArmor.map(String)),
  );
  if (!plain.success) throw new Error(plain.error.message);
  const definition = plain.data.definition as Record<string, unknown>;
  expect((await importCase(c.family, c.lines)).armor).toEqual(
    JSON.parse(
      JSON.stringify({
        armor: definition.armor,
        armorPerTrooper: definition.armorPerTrooper,
      }),
    ),
  );
});

// MegaMek loads -12 in place; MekStation's unit contract needs armor of 0 or
// more, so the import refuses it and names the line (BlkParser.RULES.md).
it.each(
  BLK_ARMOR_CASES.filter((c) => c.case === 'minus_mid').map(
    (c) => [c.family, c] as const,
  ),
)('refuses negative %s armor naming the line and value', async (_, c) => {
  expect(c.javaArmor).toContain(-12);
  const text = blkArmorCaseText(c.family, c.lines);
  const res = await post(text);
  expect(res._getStatusCode()).toBe(400);
  const line = text.split('\n').indexOf('-12') + 1;
  expect(parseImportResponse(res).error?.message).toBe(
    `line ${line} "-12": MegaMek loads negative armor; MekStation refuses armor below 0`,
  );
});

// Pinned BLKInfantryFile and BLKFile never read "armor", so MegaMek loads an
// infantry unit whatever its armor block holds; the import is not refused.
it('imports infantry with negative armor, as MegaMek ignores the block', async () => {
  const res = await post(blkInfantryArmorText(['-12']));
  expect(res._getStatusCode()).toBe(201);
  const id = parseImportResponse(res).data?.unitId;
  if (!id) throw new Error('Expected saved custom identity');
  const record = getUnitRepository().getById(id);
  if (!record) throw new Error('Expected saved record');
  expect(JSON.parse(record.data)).toMatchObject({ armorPerTrooper: -12 });
});

it('keeps the later tank locations in place after a non-numeric token', async () => {
  const { armor, warnings } = await importCase(
    'tank',
    caseLines('tank', 'nonnum_mid'),
  );
  expect(armor.armor).toMatchObject({
    byLocation: { Front: 0, Right: 13, Left: 14, Rear: 15, Turret: 0 },
  });
  expect(warnings).toContainEqual(
    expect.stringMatching(/^line \d+ "abc": armor is not an integer; /),
  );
});

it('keeps the tank locations in place after a value with a trailing no-break space', async () => {
  const { armor, warnings } = await importCase(
    'tank',
    caseLines('tank', 'nbsp_trail_mid'),
  );
  expect(armor.armor).toMatchObject({
    byLocation: { Front: 0, Right: 13, Left: 14, Rear: 15, Turret: 0 },
  });
  expect(warnings).toContainEqual(
    expect.stringMatching(/^line \d+ "12\\u00a0": armor is not an integer; /),
  );
});

it('reads a decimal fighter token as MegaMek does instead of refusing', async () => {
  const { armor } = await importCase('asf', caseLines('asf', 'decimal_mid'));
  expect(armor.armor).toMatchObject({
    byArc: { nose: 0, rightWing: 13, leftWing: 14, aft: 0 },
  });
});

it('reads a prefixed battle armor token as zero', async () => {
  const { armor } = await importCase('ba', caseLines('ba', 'prefix_mid'));
  expect(armor.armorPerTrooper).toBe(0);
});

it('loads a native ProtoMek with a non-numeric armor token', async () => {
  const { armor } = await importCase('proto', caseLines('proto', 'nonnum_mid'));
  expect(armor.armor).toMatchObject({
    byLocation: {
      Head: 0,
      Torso: 13,
      'Right Arm': 14,
      'Left Arm': 15,
      Legs: 16,
      'Main Gun': 0,
    },
  });
});
