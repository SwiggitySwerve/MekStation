import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import customHandler from '@/pages/api/units/custom/[id]';
import exportHandler from '@/pages/api/units/custom/[id]/export';
import handler from '@/pages/api/units/import';
import fixtures from '@/services/conversion/__tests__/MTFParser.pinned-sources.json';
import { MTFParserService } from '@/services/conversion/MTFParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  parseUnit,
  UnitLoaderService,
} from '@/services/units/unitLoaderService';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { GyroType } from '@/types/construction/GyroType';
import { UnitContract } from '@/types/contracts';
import { getEraForYear } from '@/types/enums';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { parseImportResponse } from '../apiTestHelpers';

const source = fixtures.rows.find((row) =>
  row.path.endsWith('/Annihilator ANH-3A.mtf'),
)!;
const text = Buffer.from(source.base64, 'base64').toString('utf8');

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

async function post(body: unknown) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
  });
  req.body = body;
  await handler(req, res);
  return res;
}

beforeEach(() => getSQLiteService({ path: ':memory:' }).initialize());
afterEach(() => resetSQLiteService());

it('retains a declared XL gyro through real API persistence and loading', async () => {
  const sourceText = /^gyro:/im.test(text)
    ? text.replace(/^gyro:.*$/im, 'gyro:XL Gyro')
    : `${text}\ngyro:XL Gyro`;
  const response = await post({ sourceFormat: 'mtf', sourceText });
  expect(response._getStatusCode()).toBe(201);
  const id = parseImportResponse(response).data?.unitId;
  if (!id) throw new Error('Expected persisted XL source');
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id },
  });
  await customHandler(req, res);
  expect(res._getStatusCode()).toBe(200);
  const definition = parseUnit(JSON.parse(res._getData()).parsedData);
  expect(definition.gyro?.type).toBe('XL');
  expect(
    new UnitLoaderService().mapToUnitState(definition, false).gyroType,
  ).toBe(GyroType.XL);
});

it('imports a design whose file leaves the model blank, as MegaMek publishes 133', async () => {
  const response = await post({
    sourceFormat: 'mtf',
    sourceText: text.replace(/^model:.*$/im, 'model:'),
  });
  expect(response._getStatusCode()).toBe(201);
  const id = parseImportResponse(response).data?.unitId;
  if (!id) throw new Error('Expected persisted unit');
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id },
  });
  await customHandler(req, res);
  const definition = parseUnit(JSON.parse(res._getData()).parsedData);
  expect(
    new UnitLoaderService().mapToUnitState(definition, false),
  ).toMatchObject({ name: 'Annihilator', model: '' });
});

it('saves the raw gyro, cockpit and heat sink tokens and the import diagnostics with the unit', async () => {
  // Java loads an unrecognised gyro, cockpit and heat sink with a default
  // (MtfFile.java:252-269, :566-598). The
  // derived values follow Java; nothing is lost: the source tokens and a
  // unit-level diagnostic per defaulted field persist and come back on reopen.
  const sourceText = text
    .replace(/^gyro:.*$/im, 'gyro:Quantum Gyro')
    .replace(/^cockpit:.*$/im, 'cockpit:Mystery Cockpit')
    .replace(/^heat sinks:(\d+) .*$/im, 'heat sinks:$1 Dissipators');
  expect(sourceText).toContain('gyro:Quantum Gyro');
  expect(sourceText).toContain('cockpit:Mystery Cockpit');
  expect(sourceText).toMatch(/^heat sinks:\d+ Dissipators$/m);
  const response = await post({ sourceFormat: 'mtf', sourceText });
  expect(response._getStatusCode()).toBe(201);
  const imported = parseImportResponse(response);
  const id = imported.data?.unitId;
  if (!id) throw new Error('Expected persisted unit');
  // The import result carries the same facts as warnings.
  expect(JSON.parse(response._getData()).data.warnings).toHaveLength(3);

  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id },
  });
  await customHandler(req, res);
  expect(res._getStatusCode()).toBe(200);
  const definition = parseUnit(JSON.parse(res._getData()).parsedData);
  const heatSinkCount = /^heat sinks:(\d+) /m.exec(sourceText)?.[1];

  // Derived values: what the pinned loader would pick.
  expect(definition.gyro?.type).toBe('STANDARD');
  expect(definition.cockpit).toBe('STANDARD');
  expect(definition.heatSinks?.type).toBe('SINGLE');
  expect(String(definition.heatSinks?.count)).toBe(heatSinkCount);
  // Retained, distinct from the derived values.
  expect(definition).toHaveProperty('mtfSource.gyro', 'Quantum Gyro');
  expect(definition).toHaveProperty('mtfSource.cockpit', 'Mystery Cockpit');
  expect(definition).toHaveProperty(
    'mtfSource.heatSinks',
    `${heatSinkCount} Dissipators`,
  );
  expect(definition).toHaveProperty('mtfSource.diagnostics', [
    {
      field: 'gyro',
      raw: 'Quantum Gyro',
      applied: 'STANDARD',
      reason: 'java-default',
      javaRef: 'MtfFile.java:252-259',
    },
    {
      field: 'cockpit',
      raw: 'Mystery Cockpit',
      applied: 'STANDARD',
      reason: 'java-default',
      javaRef: 'MtfFile.java:262-269; Mek.java:4935-4950',
    },
    {
      field: 'heatSinks',
      raw: `${heatSinkCount} Dissipators`,
      applied: 'SINGLE',
      reason: 'java-default',
      javaRef: 'MtfFile.java:566-598',
    },
  ]);
});

it('keeps no diagnostics on a unit whose components were all recognised', async () => {
  const response = await post({ sourceFormat: 'mtf', sourceText: text });
  expect(response._getStatusCode()).toBe(201);
  const id = parseImportResponse(response).data?.unitId;
  if (!id) throw new Error('Expected persisted unit');
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id },
  });
  await customHandler(req, res);
  const definition = parseUnit(JSON.parse(res._getData()).parsedData);
  expect(definition).toHaveProperty('mtfSource.gyro', 'Compact Gyro');
  expect(definition).not.toHaveProperty('mtfSource.diagnostics');
});

it('persists a crit-only variable mount through API import, GET and custom save/reload', async () => {
  const sourceText =
    text.replace(/^mass:.*$/im, 'mass:80') +
    `\nLeft Arm:\n${Array(8).fill('Mace (R) (OMNIPOD)').join('\n')}\n`;
  const response = await post({ sourceFormat: 'mtf', sourceText });
  expect(response._getStatusCode()).toBe(201);
  const id = parseImportResponse(response).data?.unitId;
  if (!id) throw new Error('Expected custom identity');
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id },
  });
  await customHandler(req, res);
  expect(res._getStatusCode()).toBe(200);
  const stored = getUnitRepository().getById(id);
  if (!stored) throw new Error('Expected SQLite data');
  const definition = UnitContract.parse(JSON.parse(stored.data));
  expect(JSON.parse(res._getData()).parsedData).toEqual(definition);
  expect(definition.equipment?.filter((item) => item.id === 'mace')).toEqual([
    {
      id: 'mace',
      location: 'LEFT_ARM',
      slots: [0, 1, 2, 3, 4, 5, 6, 7],
      isRearMounted: true,
      isOmniPodMounted: true,
    },
  ]);
  const loader = new UnitLoaderService();
  const state = loader.mapToUnitState(parseUnit(definition), false);
  const saved = serializeCustomUnitState(state, {
    id: 'custom-slot-copy',
    chassis: state.chassis,
    variant: 'Slot copy',
    era: getEraForYear(state.year),
  });
  const savedResponse = await post(saved);
  expect(savedResponse._getStatusCode()).toBe(201);
  const copyId = parseImportResponse(savedResponse).data?.unitId;
  if (!copyId) throw new Error('Expected saved copy');
  const copy = getUnitRepository().getById(copyId);
  if (!copy) throw new Error('Expected SQLite copy');
  const reloaded = loader.mapToUnitState(
    parseUnit(JSON.parse(copy.data)),
    false,
  );
  for (const equipment of [state.equipment, reloaded.equipment]) {
    expect(
      equipment.filter((item) => item.equipmentId === 'mace'),
    ).toMatchObject([
      {
        weight: 8,
        criticalSlots: 8,
        slots: [0, 1, 2, 3, 4, 5, 6, 7],
        isRearMounted: true,
        isOmniPodMounted: true,
      },
    ]);
    expect(
      equipment.filter((item) => item.equipmentId === 'mace'),
    ).toHaveLength(1);
  }
});

it('imports pinned MTF, renames a conflict and reloads its custom identity without rewriting source', async () => {
  expect(createHash('sha256').update(text).digest('hex')).toBe(source.sha256);
  const res = await post({ sourceFormat: 'mtf', sourceText: text });
  expect(res._getStatusCode()).toBe(201);
  const result = parseImportResponse(res);
  const id = result.data?.unitId;
  expect(id).toMatch(/^custom-/);
  if (!id) throw new Error('Expected saved custom identity');
  const saved = getUnitRepository().getById(id);
  if (!saved) throw new Error('Expected persisted unit');
  const parsed = new MTFParserService().parse(text);
  const savedDefinition: unknown = JSON.parse(saved.data);
  expect(savedDefinition).toEqual(UnitContract.parse(parsed.unit));
  expect(savedDefinition).toHaveProperty('mtfSource.text', text);
  const originalFetch = global.fetch;
  global.fetch = jest.fn(async (input) => {
    expect(String(input)).toMatch(/^\/api\/units\/custom\/custom-/);
    const requestedId = String(input).split('/').pop();
    const { req, res: response } = createMocks<NextApiRequest, NextApiResponse>(
      {
        method: 'GET',
        query: { id: requestedId },
      },
    );
    await customHandler(req, response);
    return {
      ok: response._getStatusCode() === 200,
      json: async () => JSON.parse(response._getData()),
    } as Response;
  });
  try {
    expect(await loadUnitDefinition('battlemechs', id, 'custom')).toMatchObject(
      {
        success: true,
        family: 'battlemechs',
        reference: { source: 'custom', id, version: 1 },
        definition: {
          id,
          unitType: 'BattleMech',
          mtfSource: { text },
          engine: parsed.unit?.engine,
          armor: parsed.unit?.armor,
          criticalSlots: parsed.unit?.criticalSlots,
        },
      },
    );
    const duplicate = await post({ sourceFormat: 'mtf', sourceText: text });
    expect(duplicate._getStatusCode()).toBe(409);
    expect(parseImportResponse(duplicate).error?.suggestedName).toBe(
      'ANH-3A-Custom-1',
    );
    expect(getUnitRepository().list()).toHaveLength(1);
    expect(getUnitRepository().getById(id)?.data).toBe(saved.data);
    const renamed = await post({
      sourceFormat: 'mtf',
      sourceText: text,
      variant: '  ANH-3A-Renamed  ',
    });
    expect(renamed._getStatusCode()).toBe(201);
    const renamedId = parseImportResponse(renamed).data?.unitId;
    if (!renamedId) throw new Error('Expected renamed custom identity');
    expect(renamedId).not.toBe(id);
    const renamedUnit = getUnitRepository().getById(renamedId);
    expect(renamedUnit?.variant).toBe('ANH-3A-Renamed');
    const renamedDefinition = await loadUnitDefinition(
      'battlemechs',
      renamedId,
      'custom',
    );
    expect(renamedDefinition).toMatchObject({
      success: true,
      reference: { source: 'custom', id: renamedId, version: 1 },
      definition: {
        id: renamedId,
        model: 'ANH-3A-Renamed',
        variant: 'ANH-3A-Renamed',
        mtfSource: { text },
      },
    });
    expect(getUnitRepository().getById(id)?.data).toBe(saved.data);
  } finally {
    global.fetch = originalFetch;
  }
});

it.each([
  ['missing text', { sourceFormat: 'mtf' }],
  ['non-string text', { sourceFormat: 'mtf', sourceText: 42 }],
  ['invalid source', { sourceFormat: 'mtf', sourceText: 'not a unit' }],
  [
    'invalid contract',
    { sourceFormat: 'mtf', sourceText: text.replace(/^mass:.*$/m, 'mass:-1') },
  ],
  ['unknown format', { sourceFormat: 'bfs', sourceText: text }],
  ['primitive body', 42],
  ['array body', []],
  [
    'empty MTF variant',
    { sourceFormat: 'mtf', sourceText: text, variant: ' ' },
  ],
  [
    'non-string MTF variant',
    { sourceFormat: 'mtf', sourceText: text, variant: 42 },
  ],
])(
  'rejects %s with client diagnostics and no persisted unit',
  async (_name, body) => {
    const res = await post(body);
    expect(res._getStatusCode()).toBe(400);
    expect(parseImportResponse(res)).toMatchObject({
      success: false,
      error: { message: expect.any(String) },
    });
    expect(getUnitRepository().list()).toHaveLength(0);
  },
);

it.each([
  ['LA armor', 'abc'],
  ['RTC armor', 'abc'],
  ['mass', 'abc'],
  ['walk mp', 'abc'],
  ['jump mp', 'abc'],
  ['era', 'abc'],
  ['Base Chassis Heat Sinks', 'abc'],
  // Pinned MegaMek refuses these too (Integer.parseInt is strict).
  ['mass', '12abc'],
  ['mass', ''],
  ['RTC armor', ''],
  ['rules level', 'abc'],
  ['mul id', 'abc'],
])(
  'refuses a non-numeric %s with 400 naming the line and the field',
  async (field, value) => {
    const pattern = new RegExp(`^${field}:.*$`, 'im');
    const sourceText = pattern.test(text)
      ? text.replace(pattern, `${field}:${value}`)
      : `${text}\n${field}:${value}`;
    const line = sourceText.split(/\r?\n/).indexOf(`${field}:${value}`) + 1;
    expect(line).toBeGreaterThan(0);
    const res = await post({ sourceFormat: 'mtf', sourceText });
    expect(res._getStatusCode()).toBe(400);
    expect(parseImportResponse(res)).toMatchObject({
      success: false,
      error: {
        message: 'MTF source parsing failed',
        validationErrors: [
          `line ${line} ${JSON.stringify(`${field}:${value}`)}: ${field} must be a whole number`,
        ],
      },
    });
    expect(getUnitRepository().list()).toHaveLength(0);
  },
);

it('refuses an MTF without its mass line with 400 naming the field', async () => {
  const sourceText = text.replace(/^mass:.*\r?\n/m, '');
  expect(sourceText).not.toBe(text);
  const res = await post({ sourceFormat: 'mtf', sourceText });
  expect(res._getStatusCode()).toBe(400);
  expect(parseImportResponse(res)).toMatchObject({
    success: false,
    error: {
      message: 'MTF source parsing failed',
      validationErrors: ['no "mass:" line (mass is required)'],
    },
  });
  expect(getUnitRepository().list()).toHaveLength(0);
});

it.each([
  ['mass:50.0', 'line 34 "mass:50.0": mass must be a whole number'],
  [
    'engine:300',
    'line 35 "engine:300": engine rating must be a whole number followed by a space and the engine type',
  ],
])(
  'answers 400 for %s with the line, its text and the rule',
  async (line, message) => {
    const field = line.slice(0, line.indexOf(':'));
    const sourceText = text.replace(new RegExp(`^${field}:.*$`, 'm'), line);
    expect(sourceText.split(/\r?\n/)[33 + Number(field === 'engine')]).toBe(
      line,
    );
    const res = await post({ sourceFormat: 'mtf', sourceText });
    expect(res._getStatusCode()).toBe(400);
    expect(parseImportResponse(res)).toEqual({
      success: false,
      error: {
        message: 'MTF source parsing failed',
        validationErrors: [message],
        warnings: [],
      },
    });
    expect(getUnitRepository().list()).toHaveLength(0);
  },
);

it('retains unsupported source diagnostics rather than admitting substituted fields', async () => {
  const res = await post({
    sourceFormat: 'mtf',
    sourceText: text
      .replace(/^Config:.*$/m, 'Config:Biped Mystery')
      .replace(/^engine:.*$/m, 'engine:300 Mystery Engine'),
  });
  expect(res._getStatusCode()).toBe(400);
  expect(parseImportResponse(res).error).toMatchObject({
    validationErrors: expect.arrayContaining([
      expect.stringContaining('configuration'),
    ]),
    warnings: expect.arrayContaining([
      expect.stringContaining('Mystery Engine'),
    ]),
  });
  expect(getUnitRepository().list()).toHaveLength(0);
});

it('round-trips an exported envelope and an edited raw export through JSON import', async () => {
  const first = await post({ sourceFormat: 'mtf', sourceText: text });
  const id = parseImportResponse(first).data?.unitId;
  if (!id) throw new Error('Expected imported unit');
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id },
  });
  await exportHandler(req, res);
  expect(res._getStatusCode()).toBe(200);
  const envelope = JSON.parse(res._getData());
  // The dialog renames a conflicting JSON import in both variant and model.
  const renamed = {
    ...envelope,
    unit: { ...envelope.unit, variant: 'Backup', model: 'Backup' },
  };
  const imported = await post(renamed);
  expect(imported._getStatusCode()).toBe(201);
  const copyId = parseImportResponse(imported).data?.unitId;
  if (!copyId) throw new Error('Expected imported envelope');
  expect(JSON.parse(getUnitRepository().getById(copyId)!.data)).toEqual(
    renamed.unit,
  );
  const raw = await post({ ...envelope.unit, variant: 'Raw', model: 'Raw' });
  expect(raw._getStatusCode()).toBe(201);
  expect(getUnitRepository().list()).toHaveLength(3);
});

it.each([
  [
    'envelope with a non-numeric tonnage',
    (unit: Record<string, unknown>) => ({
      formatVersion: '1.0.0',
      unit: { ...unit, variant: 'Bad', model: 'Bad', tonnage: 'heavy' },
    }),
    'tonnage',
  ],
  [
    'raw file without a unit type',
    (unit: Record<string, unknown>) => {
      const { unitType: _unitType, ...rest } = unit;
      return { ...rest, variant: 'Bad', model: 'Bad' };
    },
    'unitType',
  ],
  [
    'raw file whose family does not own its unit type',
    (unit: Record<string, unknown>) => ({
      ...unit,
      family: 'vehicles',
      variant: 'Bad',
      model: 'Bad',
    }),
    'unitType',
  ],
])(
  'refuses a malformed JSON %s with field diagnostics and no write',
  async (_label, malform, field) => {
    const first = await post({ sourceFormat: 'mtf', sourceText: text });
    const id = parseImportResponse(first).data?.unitId;
    if (!id) throw new Error('Expected imported unit');
    const unit = JSON.parse(getUnitRepository().getById(id)!.data);
    const before = getUnitRepository().list();
    const res = await post(malform(unit));
    expect(res._getStatusCode()).toBe(400);
    const error = parseImportResponse(res).error;
    expect(error?.message).toBe('Validation failed');
    expect(error?.validationErrors?.join('; ')).toContain(field);
    expect(getUnitRepository().list()).toEqual(before);
  },
);

it('retains structurally representable construction-invalid armor without a new validity gate', async () => {
  const overArmored = text.replace(/^HD armor:.*$/m, 'HD armor:99');
  expect(overArmored).not.toBe(text);
  const res = await post({ sourceFormat: 'mtf', sourceText: overArmored });
  expect(res._getStatusCode()).toBe(201);
  const id = parseImportResponse(res).data?.unitId;
  if (!id) throw new Error('Expected imported unit');
  const saved = getUnitRepository().getById(id);
  if (!saved) throw new Error('Expected persisted unit');
  expect(JSON.parse(saved.data)).toHaveProperty('armor.allocation.HEAD', 99);
});
