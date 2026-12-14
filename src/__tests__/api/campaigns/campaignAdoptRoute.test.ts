/**
 * /api/campaigns/[id]/adopt (task 1.4, design D8 + D10).
 *
 * The endpoint that takes a browser's legacy copy and makes this server
 * its source. What is being pinned here is mostly refusals and ordering:
 *
 * - an id the server already holds is a `409`, never an overwrite;
 * - the import is attempted BEFORE the record is created, so a failed
 *   import leaves nothing half-adopted behind;
 * - a mismatched envelope id is rejected rather than trusted.
 *
 * @spec openspec/changes/design-campaign-authority-and-sync/design.md (D8, D10)
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import adoptHandler from '@/pages/api/campaigns/[id]/adopt';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { readCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

const CAMPAIGN_ID = 'campaign-legacy-copy';

/** A browser copy: disjoint forces so the projection accepts it. */
function browserEnvelope(campaignId = CAMPAIGN_ID, version = 6) {
  const campaign = buildPopulatedCampaign();
  const forces = Array.from(campaign.forces.values());
  return buildSerializedCampaign(
    {
      ...campaign,
      id: campaignId,
      forces: new Map(
        forces.map((force, index) => [
          force.id,
          { ...force, unitIds: [`unit-${index}`] },
        ]),
      ),
    },
    'device-legacy',
    version,
  );
}

function storeCampaign(record: SerializedCampaign): void {
  getSQLiteService()
    .getDatabase()
    .prepare(
      `INSERT OR REPLACE INTO campaigns
         (id, version, schema_version, name, faction_id, campaign_date,
          balance, origin_device_id, saved_at, payload)
       VALUES (?, 1, 2, ?, 'mercenary', '3025-01-01T00:00:00.000Z',
               0, 'device-legacy', '2026-08-23T00:00:00.000Z', ?)`,
    )
    .run(record.campaignId, record.campaignId, JSON.stringify(record));
}

async function call(
  method: RequestMethod,
  body?: Body,
  campaignId = CAMPAIGN_ID,
): Promise<{ status: number; json: unknown }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id: campaignId },
    body,
  });
  await adoptHandler(req, res);
  return { status: res._getStatusCode(), json: res._getJSONData() };
}

describe('campaign adopt route', () => {
  beforeEach(() => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
  });

  afterEach(() => {
    resetSQLiteService();
  });

  it('adopts a browser copy this server has never held', async () => {
    const envelope = browserEnvelope();

    const result = await call('POST', { envelope });

    expect(result.status).toBe(201);
    const stored = readCampaign(CAMPAIGN_ID);
    expect(stored.kind).toBe('ok');
    if (stored.kind !== 'ok') throw new Error('unreachable');
    // The server now sources the campaign the browser was holding.
    expect(stored.record.authority).toEqual({ role: 'source' });
  });

  it.each([
    ['canonical', 'atlas-as7-d', 1],
    ['custom', 'custom-no-version', undefined],
    ['custom', 'custom-pruned', 7],
  ] as const)(
    'preserves historical %s reference %s without first-time capture',
    async (unitSource, unitRef, sourceVersion) => {
      const old = browserEnvelope();
      const unit = {
        unitId: 'unit-0',
        unitRef,
        unitSource,
        sourceVersion,
        unitName: 'Old unit',
        chassisVariant: 'Atlas',
        readiness: 'Ready',
      };
      const units = Array.from(
        buildPopulatedCampaign().forces.keys(),
        (_, index) => ({ ...unit, unitId: `unit-${index}` }),
      );
      const rosterProjection = {
        campaignId: CAMPAIGN_ID,
        units,
        pilots: [],
        missions: [],
        activeMissionId: null,
        missionCount: 0,
      };
      const envelope = { ...old, body: { ...old.body, rosterProjection } };
      const result = await call('POST', { envelope });
      if (result.status !== 201) throw new Error(JSON.stringify(result));
      expect(readCampaign(CAMPAIGN_ID)).toMatchObject({
        kind: 'ok',
        record: {
          body: {
            rosterProjection: JSON.parse(JSON.stringify(rosterProjection)),
          },
        },
      });
      expect(readCampaignMigrationMarker(CAMPAIGN_ID).kind).toBe('ok');
      expect(
        readCampaignUnitConstruction(
          getSQLiteService().getDatabase(),
          CAMPAIGN_ID,
          unit.unitId,
        ),
      ).toBeNull();
    },
  );

  it('rejects invalid historical roster claims before importing the journal', async () => {
    const old = browserEnvelope();
    const unit = {
      unitId: 'unit-0',
      unitRef: 'atlas-as7-d',
      unitName: 'Old unit',
      chassisVariant: 'Atlas',
      readiness: 'Ready',
    };
    const rosterProjection = {
      campaignId: CAMPAIGN_ID,
      units: [unit, unit],
      pilots: [],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    };
    const envelope = { ...old, body: { ...old.body, rosterProjection } };
    expect((await call('POST', { envelope })).status).toBe(422);
    expect(readCampaign(CAMPAIGN_ID).kind).toBe('not_found');
    expect(readCampaignMigrationMarker(CAMPAIGN_ID).kind).not.toBe('ok');
  });

  it('refuses to import over a campaign the server already holds', async () => {
    const existing = browserEnvelope();
    storeCampaign(existing);

    const result = await call('POST', { envelope: browserEnvelope() });

    expect(result.status).toBe(409);
    expect(result.json).toMatchObject({
      kind: 'refused',
      reason: 'campaign-already-adopted',
    });
    // Whatever the server holds is untouched — an import is not a merge.
    const stored = readCampaign(CAMPAIGN_ID);
    expect(stored.kind).toBe('ok');
  });

  it('rejects an envelope whose id disagrees with the url', async () => {
    const result = await call('POST', {
      envelope: browserEnvelope('some-other-campaign'),
    });

    expect(result.status).toBe(400);
    expect(readCampaign(CAMPAIGN_ID).kind).toBe('not_found');
  });

  it('rejects a body with no envelope', async () => {
    const result = await call('POST', {});

    expect(result.status).toBe(400);
    expect(readCampaign(CAMPAIGN_ID).kind).toBe('not_found');
  });

  it('creates nothing when the campaign cannot be projected', async () => {
    const campaign = buildPopulatedCampaign();
    const forces = Array.from(campaign.forces.values());
    // Both forces claim the same unit: the projection refuses it. With the
    // import attempted first, the id must be left completely clean.
    const collided = buildSerializedCampaign(
      {
        ...campaign,
        id: CAMPAIGN_ID,
        forces: new Map(
          forces.map((force) => [force.id, { ...force, unitIds: ['unit-0'] }]),
        ),
      },
      'device-legacy',
      4,
    );

    const result = await call('POST', { envelope: collided });

    // Journal authority is on, so the adoption imports the genesis before
    // it creates the record: the projection's refusal answers 500 and the
    // id is left with no record.
    expect(result.status).toBe(500);
    expect(readCampaign(CAMPAIGN_ID).kind).toBe('not_found');
  });

  it('allows only POST', async () => {
    const result = await call('GET');

    expect(result.status).toBe(405);
  });
});
