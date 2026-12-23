/**
 * Campaign PUT genesis through the live item route (U35's admission row
 * (a), pinned by U35d). Journal authority is on in production with no
 * override, so with campaign/combat E2E arms disarmed a create at
 * baseVersion 0 appends the genesis snapshot, writes a journal-native
 * marker with no imported baseline and leaves exactly one effective
 * campaign branch row.
 *
 * Red on the baseline before U35d: the constant was false and only the
 * deleted e2e fixture arm could open the create's genesis, so the marker
 * read not_found with no event and no branch row.
 * @spec openspec/specs/campaign-authority/spec.md
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';
import fs from 'node:fs';
import path from 'node:path';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { campaignPackSchema } from '@/lib/scenarioPacks/packSchemas';
import { stampPackIds } from '@/lib/scenarioPacks/packStamping';
import idHandler from '@/pages/api/campaigns/[id]';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { useCampaignE2eEnvironment } from './campaignE2eEnvironment';

type Mocks = ReturnType<typeof createMocks<NextApiRequest, NextApiResponse>>;

/** Invoke the item route with the same contract as the persistence suite. */
function callId(
  method: RequestMethod,
  id: string,
  body?: Body,
): Promise<Mocks> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id },
    body,
  });
  return idHandler(req, res).then(() => ({ req, res }));
}

/**
 * Disjoint force membership so the genesis projection accepts the
 * envelope (the shared fixture double-claims the same unit ids).
 */
function disjointEnvelope(campaignId: string): SerializedCampaign {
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
    'device-genesis-route',
    1,
  );
}

/** The campaign stream's committed journal event types in revision order. */
function campaignEventTypes(campaignId: string): string[] {
  return (
    getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT event_type AS type FROM event_journal_events
          WHERE stream_type = 'campaign' AND stream_id = ?
          ORDER BY stream_revision`,
      )
      .all(campaignId) as { readonly type: string }[]
  ).map((row) => row.type);
}

/** Counts the campaign stream's effective event_history_branches rows. */
function effectiveCampaignBranchRows(campaignId: string): number {
  const row = getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT COUNT(*) AS count FROM event_history_branches b
         JOIN event_history_effective_heads h
           ON h.stream_type = b.stream_type AND h.stream_id = b.stream_id
          AND h.branch_id = b.branch_id
        WHERE b.stream_type = 'campaign' AND b.stream_id = ?
          AND b.status = 'effective'`,
    )
    .get(campaignId) as { readonly count: number };
  return row.count;
}

describe('campaign PUT genesis', () => {
  useCampaignE2eEnvironment();
  beforeEach(() => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
  });

  afterEach(() => {
    resetSQLiteService();
  });

  it('a create at baseVersion 0 appends the genesis, a journal-native marker and one effective campaign branch row', async () => {
    const id = 'camp-genesis';
    const put = await callId('PUT', id, {
      envelope: disjointEnvelope(id),
      baseVersion: 0,
    });

    expect(put.res._getStatusCode()).toBe(200);
    const stored = readCampaignMigrationMarker(id);
    expect(stored.kind).toBe('ok');
    if (stored.kind !== 'ok') return;
    expect(stored.marker.state).toBe('journal');
    expect(stored.marker.importedBaseline).toBeNull();
    expect(campaignEventTypes(id)).toEqual(['CampaignSnapshotPublished']);
    expect(effectiveCampaignBranchRows(id)).toBe(1);
  });

  it('replaces a caller-supplied choice with the pinned v1 default in both the initial record and its journal genesis', async () => {
    const id = 'untrusted-genesis';
    const envelope = disjointEnvelope(id);
    const houseRules = {
      baseId: 'mekstation',
      baseVersion: 1,
      revision: 1,
      overrides: { rangedPenaltyPerWound: 0 },
    };
    const put = await callId('PUT', id, {
      baseVersion: 0,
      envelope: { ...envelope, body: { ...envelope.body, houseRules } },
    });
    const pinned = { ...houseRules, overrides: {} };
    expect(put.res._getStatusCode()).toBe(200);
    expect(
      (put.res._getJSONData() as SerializedCampaign).body.houseRules,
    ).toEqual(pinned);
    const stored = readCampaign(id);
    if (stored.kind !== 'ok') throw new Error(stored.kind);
    expect(stored.record.body.houseRules).toEqual(pinned);
    const rows = getSQLiteService()
      .getDatabase()
      .prepare(`
      SELECT event_version, json_type(payload_json,'$.campaignEvent.payload.state.houseRules') AS rules
      FROM event_journal_events WHERE stream_type='campaign' AND stream_id=?
    `)
      .all(id);
    expect(rows).toEqual([{ event_version: 2, rules: 'object' }]);
  });

  it.each(['maintenance-repairbay', 'economy-midcampaign'])(
    'loads the generated %s pack through the same PUT used by browser parity tests',
    async (packId) => {
      const payload = campaignPackSchema.parse(
        JSON.parse(
          fs.readFileSync(
            path.join(
              process.cwd(),
              'e2e/scenario-packs/campaign',
              `${packId}.campaign.json`,
            ),
            'utf8',
          ),
        ),
      );
      const { payload: stamped, ids } = stampPackIds(payload, {
        packId,
        workerIndex: 0,
      });
      const put = await callId('PUT', ids.campaignId, {
        envelope: stamped,
        baseVersion: 0,
      });

      expect(put.res._getJSONData()).not.toHaveProperty('error');
      expect(put.res._getStatusCode()).toBe(200);
      expect(campaignEventTypes(ids.campaignId)).toEqual([
        'CampaignSnapshotPublished',
      ]);
      expect(effectiveCampaignBranchRows(ids.campaignId)).toBe(1);
    },
  );
});
