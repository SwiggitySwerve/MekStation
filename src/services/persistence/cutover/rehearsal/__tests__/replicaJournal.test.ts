/**
 * A consuming device keeps what it received in `campaign-replica` journal
 * streams. The real replica store writes both of a grant's streams here.
 * The copy is clean while its campaign is present and blocked, naming the
 * campaign, once the campaign row is gone.
 * @spec openspec/specs/campaign-persistence/spec.md
 * @spec openspec/specs/campaign-replication/spec.md
 */
import type Database from 'better-sqlite3';

import { saveOrdinaryCampaign } from '@/lib/campaign/authority/newCampaignRules';
import { buildSoloEnrollment } from '@/lib/campaign/authority/soloEnrollment';
import { twoUnitCompany } from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { generateOpaqueGrantId } from '@/lib/campaign/grants/campaignGrantGuards';
import {
  EPOCH_A,
  REPLICA_NOW,
  replicaFundsPage,
} from '@/lib/campaign/replica/__tests__/replicaTestHarness';
import {
  campaignReplicaRulesEnvelope,
  campaignReplicaRulesStreamId,
} from '@/lib/campaign/replica/campaignReplicaCommittedRules';
import {
  CAMPAIGN_REPLICA_STREAM_TYPE,
  campaignReplicaStreamId,
  parseCampaignReplicaStreamId,
} from '@/lib/campaign/replica/campaignReplicaTypes';
import { SQLiteCampaignReplicaStore } from '@/lib/campaign/replica/SQLiteCampaignReplicaStore';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { seedCoopCampaign } from '@/lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import { deleteCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';

import {
  closeArchive,
  openArchive,
} from '../../campaign/__tests__/campaignArchiveFixture';
import { SqliteHistoryKind } from '../../histories';
import { rehearseCutover } from '../rehearseCutover';
import { makeCopies } from './rehearsalFixture';

let sample: Awaited<ReturnType<typeof makeCopies>>;
beforeEach(async () => {
  sample = await makeCopies();
});
afterEach(() => sample.dispose());

/** Two delivered items and the committed-rules fact that stands at them. */
async function receive(
  db: Database.Database,
  campaignId: string,
  grantId: string,
) {
  const store = new SQLiteCampaignReplicaStore(db, () => REPLICA_NOW);
  expect(
    await store.ingest(campaignId, grantId, {
      deliveryEpochId: EPOCH_A,
      items: replicaFundsPage(campaignId, 1, 2),
    }),
  ).toMatchObject({ kind: 'applied', appended: 2 });
  expect(
    await store.recordCommittedRules(campaignId, grantId, {
      deliveryEpochId: EPOCH_A,
      throughDeliverySequence: 2,
      houseRules: undefined,
    }),
  ).toEqual({ kind: 'recorded' });
  expect(
    db
      .prepare(
        'SELECT count(DISTINCT stream_id) FROM event_journal_events WHERE stream_type=?',
      )
      .pluck()
      .get(CAMPAIGN_REPLICA_STREAM_TYPE),
  ).toBe(2);
}

const rehearse = () =>
  rehearseCutover({
    ...sample.input,
    browser: null,
    matches: null,
    files: null,
  });

it('keeps a copy clean when a replica journal has its campaign', async () => {
  const grantId = generateOpaqueGrantId();
  const db = openArchive(sample.input.campaign);
  try {
    const saved = db
      .transaction(() =>
        saveOrdinaryCampaign(
          buildSoloEnrollment('ordinary', twoUnitCompany()),
          0,
        ),
      )
      .immediate();
    expect(saved.kind).toBe('ok');
    await receive(db, 'ordinary', grantId);
  } finally {
    closeArchive();
  }
  const { report } = await rehearse();
  expect(report.blockers).toEqual([]);
  expect(report.clean).toBe(true);
  expect(report.campaigns).toEqual([
    { campaignId: 'ordinary', unclaimed: false, status: 'active' },
  ]);
  for (const stage of [report.stages.restored, report.stages.converted])
    expect(stage.histories.histories[SqliteHistoryKind.JournalStream]).toBe(2);
  expect(JSON.stringify(report)).not.toContain(grantId);
});

it('blocks a replica journal whose campaign is missing and names the campaign', async () => {
  const id = 'vanished';
  const grantId = generateOpaqueGrantId();
  const db = openArchive(sample.input.campaign);
  try {
    await receive(db, id, grantId);
    expect(
      db.prepare('SELECT count(*) FROM campaigns WHERE id=?').pluck().get(id),
    ).toBe(0);
  } finally {
    closeArchive();
  }
  const { report } = await rehearse();
  expect(report.campaigns).toEqual([]);
  expect(report.blockers).toEqual([
    { code: 'missing-campaign', id, reason: 'campaign-replica' },
  ]);
  expect(report.clean).toBe(false);
  expect(report.activationReady).toBe(false);
  expect(JSON.stringify(report)).not.toContain(grantId);
});

it('lists both source and replica evidence for the same missing campaign', async () => {
  const id = 'former-source';
  const grantId = generateOpaqueGrantId();
  const db = openArchive(sample.input.campaign);
  try {
    await seedCoopCampaign(id);
    await receive(db, id, grantId);
    expect(deleteCampaign(id)).toEqual({ kind: 'ok' });
  } finally {
    closeArchive();
  }
  const { report } = await rehearse();
  expect(report.blockers).toHaveLength(3);
  expect(report.blockers).toEqual(
    expect.arrayContaining([
      { code: 'missing-campaign', id, reason: 'campaign_authority_migration' },
      { code: 'missing-campaign', id, reason: 'campaign-journal' },
      { code: 'missing-campaign', id, reason: 'campaign-replica' },
    ]),
  );
  expect(report.activationReady).toBe(false);
  expect(JSON.stringify(report)).not.toContain(grantId);
});

/** One verified journal row in a replica stream the replica store did not name. */
async function appendStray(db: Database.Database, streamId: string) {
  const commandId = `stray:${streamId}`;
  const result = await new SQLiteEventJournal(db, () => REPLICA_NOW).append({
    streamType: CAMPAIGN_REPLICA_STREAM_TYPE,
    streamId,
    expectedBranchId: ROOT_EVENT_BRANCH_ID,
    expectedRevision: 0,
    commandId,
    principal: {
      actorKind: 'system',
      actorId: 'campaign-replica-ingest',
      authorityType: 'campaign-replica',
      authorityId: streamId,
    },
    events: [
      {
        eventId: commandId,
        eventType: 'CampaignReplicaCommittedRules',
        eventVersion: 1,
        correlationId: commandId,
        causationEventIds: [],
        occurredAt: REPLICA_NOW,
        payload: campaignReplicaRulesEnvelope({
          deliveryEpochId: EPOCH_A,
          throughDeliverySequence: 1,
          houseRules: undefined,
        }),
        entityRefs: [],
      },
    ],
  });
  expect(result.kind).toBe('committed');
}

const orphanGrant = generateOpaqueGrantId();
it.each([
  { name: 'no grant separator', streamId: 'detached', owner: null },
  {
    name: 'incomplete rules key',
    streamId: 'detached#committed-rules#',
    owner: null,
  },
  {
    name: 'a damaged grant suffix',
    streamId: `vanished#${orphanGrant}#x`,
    owner: null,
  },
  {
    name: 'two possible grant IDs',
    streamId: `vanished#${orphanGrant}#${generateOpaqueGrantId()}`,
    owner: null,
  },
  {
    name: 'a grant hidden inside a copied rules key',
    streamId: campaignReplicaStreamId(
      campaignReplicaRulesStreamId('vanished', orphanGrant),
      generateOpaqueGrantId(),
    ),
    owner: null,
  },
  {
    name: 'rules without their item stream',
    streamId: campaignReplicaRulesStreamId('lost#east', orphanGrant),
    owner: 'lost#east',
  },
])(
  'blocks $name and reports only the campaign the stream identifies',
  async ({ streamId, owner }) => {
    const db = openArchive(sample.input.campaign);
    try {
      await appendStray(db, streamId);
    } finally {
      closeArchive();
    }
    const { report } = await rehearse();
    expect(report.blockers).toEqual([
      ...(owner
        ? [{ code: 'missing-campaign', id: owner, reason: 'campaign-replica' }]
        : []),
      {
        code: 'sqlite-history',
        id: owner ?? CAMPAIGN_REPLICA_STREAM_TYPE,
        reason: 'linkage-mismatch',
      },
    ]);
    expect(JSON.stringify(report)).not.toContain(streamId);
    expect(JSON.stringify(report)).not.toContain(orphanGrant);
    expect(report.clean).toBe(false);
    expect(report.activationReady).toBe(false);
  },
);

it('names the present campaign whose rules have lost their item stream', async () => {
  const id = 'present-owner';
  const db = openArchive(sample.input.campaign);
  try {
    const saved = db
      .transaction(() =>
        saveOrdinaryCampaign(buildSoloEnrollment(id, twoUnitCompany()), 0),
      )
      .immediate();
    expect(saved.kind).toBe('ok');
    await appendStray(db, campaignReplicaRulesStreamId(id, orphanGrant));
  } finally {
    closeArchive();
  }
  const { report } = await rehearse();
  expect(report.blockers).toEqual([
    { code: 'sqlite-history', id, reason: 'linkage-mismatch' },
  ]);
  expect(report.activationReady).toBe(false);
  expect(JSON.stringify(report)).not.toContain(orphanGrant);
});

it('keeps the stored item and committed-rules keys byte for byte', () => {
  expect(campaignReplicaStreamId('camp#east', 'grant')).toBe('camp#east#grant');
  expect(campaignReplicaRulesStreamId('camp#east', 'grant')).toBe(
    'camp#east#grant#committed-rules#',
  );
});

it.each([
  ['camp', 'grant'],
  ['camp#east', 'grant'],
  ['camp#grant#committed-rules#', 'grant'],
])(
  'reads the campaign %j and grant %j back from their item stream id',
  (campaignId, grantId) => {
    expect(
      parseCampaignReplicaStreamId(
        campaignReplicaStreamId(campaignId, grantId),
      ),
    ).toEqual({ campaignId, grantId });
  },
);

it.each([
  'detached',
  'camp#',
  'camp# ',
  '#grant',
  ' #grant',
  campaignReplicaRulesStreamId('camp', 'grant'),
])('reads no item stream from %j', (streamId) => {
  expect(parseCampaignReplicaStreamId(streamId)).toBeNull();
});
