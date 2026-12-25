/**
 * GET /api/campaigns/:id/assigned-design through the real route, the real
 * persistence service and a real temp SQLite file
 * (preserve-design-and-campaign-unit-identity task 1.2.2).
 *
 * The route hands back one roster unit's assigned copy and nothing else.
 * The roster unit is looked up on the stored record; the caller's ref,
 * source and version must equal it; no copy, no match or no clean read is
 * a refusal, never another design.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import assignedDesignHandler from '@/pages/api/campaigns/[id]/assigned-design';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { LIFECYCLE_RULES_REQUEST_HEADER } from '@/types/campaign/ContractLifecycleRules';
import { logger } from '@/utils/logger';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import {
  callId,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';
import {
  envelopeHolding,
  seedRow,
  storedContract,
} from './campaignLifecycleGateFixture';

/** The unit whose copy cannot be read at all, for one test. */
let mockThrowFor: string | undefined;
jest.mock('@/services/campaignPersistence/readAssignedDesign', () => {
  const actual = jest.requireActual<
    typeof import('@/services/campaignPersistence/readAssignedDesign')
  >('@/services/campaignPersistence/readAssignedDesign');
  return {
    readAssignedDesign: (
      ...args: Parameters<typeof actual.readAssignedDesign>
    ) => {
      if (args[1].unitId === mockThrowFor) throw new Error('disk fault');
      return actual.readAssignedDesign(...args);
    },
  };
});

const CAMPAIGN_ID = 'assigned-design-route';

useTempCampaignDatabase('assigned-design-route-');
afterEach(() => {
  mockThrowFor = undefined;
  resetUnitRepository();
  resetVersionRepository();
});

function rosterUnit(
  unitId: string,
  identity: Partial<IRosterUnitProjection> = {},
): IRosterUnitProjection {
  return {
    unitId,
    unitName: unitId,
    chassisVariant: 'Atlas',
    readiness: 'Ready',
    ...identity,
  };
}

const canonical = rosterUnit('atlas', {
  unitRef: atlas.id,
  unitSource: 'canonical',
});
const placeholder = rosterUnit('placeholder');

function envelope(units: readonly IRosterUnitProjection[], version = 0) {
  return buildSerializedCampaign(
    { ...buildPopulatedCampaign(), id: CAMPAIGN_ID, forces: new Map() },
    'device-assigned',
    version,
    {
      campaignId: CAMPAIGN_ID,
      units: [...units],
      pilots: [],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    },
  );
}

function seed(...units: IRosterUnitProjection[]): void {
  expect(saveCampaign(envelope(units), 0).kind).toBe('ok');
}

/** A saved library design at version 1, enrolled as a custom roster unit. */
function customUnit(): IRosterUnitProjection {
  const created = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'Assigned',
    data: { ...atlas, id: 'editor-tab', tonnage: 95 },
  });
  if (!created.success || !created.data) throw new Error('create failed');
  return rosterUnit('custom', {
    unitRef: created.data.id,
    unitSource: 'custom',
    sourceVersion: 1,
  });
}

function query(unit: Partial<IRosterUnitProjection>) {
  const out: Record<string, string> = {};
  if (unit.unitId !== undefined) out.unitId = unit.unitId;
  if (unit.unitRef !== undefined) out.unitRef = unit.unitRef;
  if (unit.unitSource !== undefined) out.unitSource = unit.unitSource;
  if (unit.sourceVersion !== undefined)
    out.sourceVersion = String(unit.sourceVersion);
  return out;
}

async function get(
  params: Record<string, string | string[]>,
  options: {
    method?: 'GET' | 'POST' | 'PUT';
    id?: string;
    reader?: string;
    body?: Record<string, unknown>;
  } = {},
): Promise<{ status: number; json: Record<string, unknown> }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: options.method ?? 'GET',
    query: { id: options.id ?? CAMPAIGN_ID, ...params },
    body: options.body,
    headers:
      options.reader === undefined
        ? {}
        : { [LIFECYCLE_RULES_REQUEST_HEADER.toLowerCase()]: options.reader },
  });
  await assignedDesignHandler(req, res);
  return {
    status: res._getStatusCode(),
    json: res._getJSONData() as Record<string, unknown>,
  };
}

function expectRefused(
  answer: { status: number; json: Record<string, unknown> },
  status: number,
): void {
  expect(answer.status).toBe(status);
  expect(answer.json).not.toHaveProperty('design');
  expect(answer.json).not.toHaveProperty('digest');
  expect(answer.json.kind).not.toBe('bound');
  expect(answer.json.kind).not.toBe('unbound');
}

describe('bound copies', () => {
  it('rejects an unavailable revision without creating a campaign or earlier copy', async () => {
    const missing = rosterUnit('missing', {
      unitRef: 'custom-missing',
      unitSource: 'custom',
      sourceVersion: 9,
    });
    const answer = await callId('PUT', CAMPAIGN_ID, {
      baseVersion: 0,
      envelope: envelope([canonical, missing]),
    });
    expect(answer).toMatchObject({
      status: 422,
      json: { error: expect.stringMatching(/custom-missing.*version 9/) },
    });
    expect(readCampaign(CAMPAIGN_ID).kind).toBe('not_found');
    expect(
      getSQLiteService()
        .getDatabase()
        .prepare(
          'SELECT unit_id FROM campaign_unit_assignment WHERE campaign_id = ?',
        )
        .all(CAMPAIGN_ID),
    ).toEqual([]);
  });

  it('explains why resubmitting an unbound legacy roster cannot repair a damaged campaign', async () => {
    const original = envelope([canonical], 1);
    seedRow(original);
    getSQLiteService()
      .getDatabase()
      .prepare('UPDATE campaigns SET payload = ? WHERE id = ?')
      .run('{', CAMPAIGN_ID);
    const attempt = await callId('PUT', CAMPAIGN_ID, {
      baseVersion: 1,
      envelope: original,
    });
    expect(attempt).toMatchObject({
      status: 422,
      json: { error: expect.stringMatching(/atlas.*campaign backup/i) },
    });
    expect(readCampaign(CAMPAIGN_ID).kind).toBe('corrupt');
  });

  it('allows a version-checked repair of a damaged envelope without replacing assignment evidence', async () => {
    const custom = customUnit();
    seed(custom);
    const copy = await get(query(custom));
    expect(getUnitRepository().delete(custom.unitRef!).success).toBe(true);
    getSQLiteService()
      .getDatabase()
      .prepare('UPDATE campaigns SET payload = ? WHERE id = ?')
      .run('{', CAMPAIGN_ID);
    for (const unknown of [
      canonical,
      { ...custom, unitId: 'other', sourceVersion: undefined },
    ]) {
      const attempt = await callId('PUT', CAMPAIGN_ID, {
        baseVersion: 1,
        envelope: envelope([custom, unknown], 1),
      });
      expect(attempt.status).toBe(422);
    }
    const answer = await callId('PUT', CAMPAIGN_ID, {
      baseVersion: 1,
      envelope: envelope([custom], 1),
    });
    expect(answer.status).toBe(200);
    expect(await get(query(custom))).toEqual(copy);
    expect((await get(query(canonical))).status).toBe(404);
  });

  it.each([
    'wrong campaign',
    'no identity',
    'duplicate identity',
    'invalid ref',
    'embedded data',
  ])('rejects %s in a roster before publishing a copy', async (problem) => {
    const input = envelope([canonical, rosterUnit('other')]);
    const roster = input.body.rosterProjection!;
    const bad =
      problem === 'wrong campaign'
        ? { ...roster, campaignId: 'not-ours' }
        : {
            ...roster,
            units: [
              canonical,
              {
                ...roster.units[1],
                ...(problem === 'duplicate identity'
                  ? { unitId: canonical.unitId }
                  : problem === 'no identity'
                    ? { unitId: '  ' }
                    : problem === 'invalid ref'
                      ? { unitRef: 23 }
                      : { data: atlas }),
              },
            ],
          };
    const answer = await callId('PUT', CAMPAIGN_ID, {
      baseVersion: 0,
      envelope: { ...input, body: { ...input.body, rosterProjection: bad } },
    });
    expect(answer.status).toBe(422);
    expect(readCampaign(CAMPAIGN_ID).kind).toBe('not_found');
  });
  it('serves the canonical copy and only the result fields', async () => {
    seed(canonical, placeholder);
    const answer = await get(query(canonical));
    expect(answer.status).toBe(200);
    expect(Object.keys(answer.json).sort()).toEqual([
      'design',
      'digest',
      'kind',
      'unitSource',
    ]);
    expect(answer.json).toMatchObject({
      kind: 'bound',
      unitSource: 'canonical',
      design: { id: atlas.id, tonnage: 100 },
    });
    expect(answer.json.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  // The wizard saves version 1 on every built-in, and a co-op battle leaves
  // it out of the identity it hands the unit's player.
  it('serves a built-in whose caller leaves out the placeholder version', async () => {
    const enrolled = { ...canonical, sourceVersion: 1 };
    seed(enrolled);
    const stated = await get(query(enrolled));
    expect(stated.json.kind).toBe('bound');
    expect(await get(query(canonical))).toEqual(stated);
    expectRefused(await get(query({ ...canonical, sourceVersion: 2 })), 409);
  });

  it('serves the same copy after library deletion and a cold database reopen', async () => {
    const custom = customUnit();
    seed(custom);
    const before = await get(query(custom));
    expect(getUnitRepository().delete(custom.unitRef!).success).toBe(true);
    const path = getSQLiteService().getDatabase().name;
    expect(path).not.toBe(':memory:');
    resetUnitRepository();
    resetVersionRepository();
    resetSQLiteService();
    getSQLiteService({ path }).initialize();
    expect(getUnitRepository().getById(custom.unitRef!)).toBeNull();
    const answer = await get(query(custom));
    expect(answer).toEqual(before);
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      kind: 'bound',
      unitSource: 'custom',
      design: { id: custom.unitRef, tonnage: 95 },
    });
  });

  it('answers unbound only for a stored unit with no assignment', async () => {
    seed(canonical, placeholder);
    const answer = await get(query(placeholder));
    expect(answer).toEqual({ status: 200, json: { kind: 'unbound' } });
  });
});

describe('the caller identity must equal the stored roster unit', () => {
  it.each([
    ['another ref', { unitRef: 'Marauder MAD-3R' }],
    ['another source', { unitSource: 'custom' as const }],
    ['a version the roster does not record', { sourceVersion: 2 }],
    ['no ref', { unitRef: undefined }],
  ])('refuses %s', async (_label, change) => {
    seed(canonical);
    expectRefused(await get(query({ ...canonical, ...change })), 409);
  });

  it('refuses a custom unit asking for another version', async () => {
    const custom = customUnit();
    seed(custom);
    expectRefused(await get(query({ ...custom, sourceVersion: 2 })), 409);
    expectRefused(
      await get(query({ ...custom, sourceVersion: undefined })),
      409,
    );
  });

  it('refuses an identity claimed for a placeholder instead of answering unbound', async () => {
    seed(canonical, placeholder);
    expectRefused(await get(query({ ...placeholder, unitRef: atlas.id })), 409);
  });

  it('refuses a unit the stored roster does not hold', async () => {
    seed(canonical);
    expectRefused(await get(query({ ...canonical, unitId: 'ghost' })), 404);
  });

  it('refuses a roster that records the unit id twice', async () => {
    seed(canonical);
    const stored = readCampaign(CAMPAIGN_ID);
    if (stored.kind !== 'ok') throw new Error('seed failed');
    const roster = stored.record.body.rosterProjection!;
    seedRow({
      ...stored.record,
      body: {
        ...stored.record.body,
        rosterProjection: {
          ...roster,
          units: [...roster.units, { ...canonical, unitRef: 'Other X-1' }],
        },
      },
    });
    expectRefused(await get(query(canonical)), 409);
  });
});

describe('a copy that cannot be read cleanly is refused', () => {
  const db = () => getSQLiteService().getDatabase();

  it('refuses altered copy bytes', async () => {
    seed(canonical);
    // Bypass the write-once trigger to simulate on-disk tampering.
    db().exec('DROP TRIGGER campaign_unit_construction_no_update');
    db()
      .prepare(
        `UPDATE campaign_unit_construction SET data = '{"id":"x"}'
          WHERE campaign_id = ? AND unit_id = ?`,
      )
      .run(CAMPAIGN_ID, canonical.unitId);
    expectRefused(await get(query(canonical)), 409);
  });

  it('refuses a missing copy whose assignment remains', async () => {
    seed(canonical);
    db()
      .prepare(
        'DELETE FROM campaign_unit_construction WHERE campaign_id = ? AND unit_id = ?',
      )
      .run(CAMPAIGN_ID, canonical.unitId);
    expectRefused(await get(query(canonical)), 409);
  });

  it('refuses an unreadable stored campaign row', async () => {
    seed(canonical);
    db()
      .prepare(`UPDATE campaigns SET payload = '{' WHERE id = ?`)
      .run(CAMPAIGN_ID);
    expectRefused(await get(query(canonical)), 500);
  });
});

describe('campaign access checks run first', () => {
  it('answers 404 for a campaign this server does not hold', async () => {
    expectRefused(await get(query(canonical), { id: 'nope' }), 404);
  });

  it('applies the stored-record reader gate', async () => {
    const base = envelopeHolding(CAMPAIGN_ID, [storedContract('v2', 2)]);
    seedRow({
      ...base,
      body: {
        ...base.body,
        rosterProjection: envelope([placeholder]).body.rosterProjection,
      },
    });
    expectRefused(await get(query(placeholder), { reader: '1' }), 426);
    // Control: a covering reader reaches the unbound answer.
    expect((await get(query(placeholder), { reader: '2' })).json).toEqual({
      kind: 'unbound',
    });
  });

  it('accepts only GET and POST', async () => {
    seed(canonical);
    expect((await get(query(canonical), { method: 'PUT' })).status).toBe(405);
  });

  it.each([
    ['no unit id', { unitRef: atlas.id }],
    ['an empty unit id', { unitId: '' }],
    ['an unknown source', { unitId: 'atlas', unitSource: 'salvage' }],
    ['a non-integer version', { unitId: 'atlas', sourceVersion: '1.5' }],
    ['a zero version', { unitId: 'atlas', sourceVersion: '0' }],
    ['a malformed digest', { unitId: 'atlas', digest: 'F'.repeat(64) }],
    ['a repeated parameter', { unitId: ['atlas', 'atlas'] }],
    ['client content', { unitId: 'atlas', design: '{"tonnage":17}' }],
  ])('answers 400 for %s', async (_label, params) => {
    seed(canonical);
    expectRefused(await get(params), 400);
  });
});

describe('many units in one request', () => {
  type Row = Record<string, unknown> & { design?: number };
  type Together = { designs: Record<string, unknown>[]; units: Row[] };
  const post = (
    units: unknown,
    options: { id?: string; reader?: string } = {},
  ) => get({}, { ...options, method: 'POST', body: { units } });
  async function together(units: readonly Record<string, unknown>[]) {
    const answer = await post(units);
    expect(answer.status).toBe(200);
    return answer.json as unknown as Together;
  }
  const db = () => getSQLiteService().getDatabase();
  const second = { ...canonical, unitId: 'atlas-2' };

  it('gives each unit the answer it gets alone and sends a design once', async () => {
    const custom = customUnit();
    seed(canonical, second, custom, placeholder);
    const asked = [
      query(canonical),
      query(custom),
      query(placeholder),
      query(second),
      { ...query(canonical), unitRef: 'Marauder MAD-3R' },
      { ...query(canonical), unitId: 'ghost' },
      { unitId: 'atlas', design: '{}' },
    ];
    const answer = await together(asked);
    expect(answer.designs).toHaveLength(2);
    const alone = await Promise.all(asked.map((unit) => get(unit)));
    expect(
      answer.units.map(({ unitId: _, design, ...rest }) =>
        design === undefined
          ? rest
          : { ...rest, design: answer.designs[design] },
      ),
    ).toEqual(alone.map(({ json }) => json));
    expect(answer.units.map(({ unitId }) => unitId)).toEqual(
      asked.map(({ unitId }) => unitId),
    );
  });

  it('refuses only the unit whose copy was altered', async () => {
    seed(canonical, second);
    db().exec('DROP TRIGGER campaign_unit_construction_no_update');
    db()
      .prepare(
        `UPDATE campaign_unit_construction SET data = '{"id":"x"}'
          WHERE campaign_id = ? AND unit_id = ?`,
      )
      .run(CAMPAIGN_ID, canonical.unitId);
    const { units, designs } = await together([
      query(canonical),
      query(second),
    ]);
    expect(units.map(({ kind }) => kind)).toEqual(['refused', 'bound']);
    expect(units[0]).not.toHaveProperty('design');
    expect(units[0]).not.toHaveProperty('digest');
    expect(designs).toHaveLength(1);
  });

  it('refuses only the unit whose read throws, as it is refused alone, and logs it', async () => {
    seed(canonical, second);
    mockThrowFor = canonical.unitId;
    const logged = jest.spyOn(logger, 'error').mockImplementation(() => {});
    const alone = await get(query(canonical));
    expectRefused(alone, 500);
    logged.mockClear();
    const { units } = await together([query(canonical), query(second)]);
    expect(units[0]).toEqual({ ...alone.json, unitId: canonical.unitId });
    expect(units[1]).toMatchObject({ kind: 'bound', unitId: second.unitId });
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('reads the campaign record once for the whole roster', async () => {
    seed(canonical, second, placeholder);
    const prepare = jest.spyOn(db(), 'prepare');
    await together([query(canonical), query(second), query(placeholder)]);
    const reads = prepare.mock.calls.filter(([sql]) =>
      /payload[\s\S]*FROM campaigns\b/i.test(sql),
    );
    prepare.mockRestore();
    expect(reads).toHaveLength(1);
  });

  it('runs the campaign checks before any unit is read', async () => {
    expectRefused(await post([query(canonical)], { id: 'nope' }), 404);
    const base = envelopeHolding(CAMPAIGN_ID, [storedContract('v2', 2)]);
    seedRow({
      ...base,
      body: {
        ...base.body,
        rosterProjection: envelope([placeholder]).body.rosterProjection,
      },
    });
    expectRefused(await post([query(placeholder)], { reader: '1' }), 426);
    expect((await post([query(placeholder)], { reader: '2' })).status).toBe(
      200,
    );
  });

  it.each([
    ['no list', undefined],
    ['text', 'atlas'],
    ['an entry that is not an object', [null]],
  ])('answers 400 for %s', async (_label, units) => {
    seed(canonical);
    expectRefused(await post(units), 400);
  });
});
