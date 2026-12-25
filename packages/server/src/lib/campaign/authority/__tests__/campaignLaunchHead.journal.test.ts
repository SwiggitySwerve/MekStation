/**
 * The launch head is the journal's effective head (roadmap unit U20,
 * owner decision OD-launch-head-gate).
 *
 * Real SQLite throughout, and no backfill call anywhere: every effective
 * head this suite reads was installed by the stream's own first journal
 * append (U19b) or was never installed. The rule pinned here:
 *
 * - a campaign with a journal stream answers the journal's effective head
 *   - the branch and revision `readEffectiveStreamHead` reads, the same
 *   seam the correction lease compares against;
 * - `no-authoritative-stream` means the campaign has no journal stream,
 *   and nothing else;
 * - a journaled campaign whose effective head is missing is refused, never
 *   answered `no-authoritative-stream` (that answer launches ungated).
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  appendCampaignCommandBatch,
  type ICampaignJournalEnvelope,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { validateExpectedBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { saveCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  campaignLaunchHeadPorts,
  campaignStreamRef,
  resolveCampaignLaunchHead,
} from '../campaignLaunchHead';
import { appendCampaignGenesis } from '../campaignSourceGenesis';

const NOW = '3025-07-04T00:00:00.000Z';

/**
 * Persists one campaign whose forces claim disjoint units (the shared
 * fixture gives both forces the same unit ids, which the genesis
 * projection rejects as a double claim) and returns the stored envelope.
 * Nothing is appended to the journal.
 */
function seedCampaign(): SerializedCampaign {
  const campaign = buildPopulatedCampaign();
  const forces = Array.from(campaign.forces.values());
  const disjoint = {
    ...campaign,
    forces: new Map(
      forces.map((force, index) => [
        force.id,
        { ...force, unitIds: [`unit-${index}`] },
      ]),
    ),
  };
  const roster = {
    campaignId: disjoint.id,
    units: forces.map((_, index) => ({
      unitId: `unit-${index}`,
      unitRef: `catalog-ref-${index}`,
      unitSource: 'canonical' as const,
      unitName: `Unit ${index}`,
      chassisVariant: `V-${index}`,
      readiness: 'Ready' as const,
    })),
    pilots: [],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  };
  const saved = saveCampaign(
    buildSerializedCampaign(disjoint, 'device-1', 0, roster),
    0,
  );
  if (saved.kind !== 'ok') throw new Error(`seed failed: ${saved.kind}`);
  return saved.record;
}

/** A journal over the test database, stamping every batch with NOW. */
function journal(): SQLiteEventJournal<ICampaignJournalEnvelope> {
  return new SQLiteEventJournal(getSQLiteService().getDatabase(), () => NOW);
}

/**
 * Appends the campaign's genesis snapshot: its first journal append, at
 * journal revision 1. The writer installs the genesis branch and the
 * effective head in the same transaction; no backfill runs.
 */
async function appendFirst(record: SerializedCampaign): Promise<void> {
  const genesis = await appendCampaignGenesis(journal(), () => undefined, {
    envelope: record,
    occurredAt: NOW,
  });
  expect(genesis.kind).toBe('genesis-appended');
}

/** Appends one CampaignDayAdvanced event at `sequence` (revision + 1). */
async function appendDayAdvanced(
  campaignId: string,
  sequence: number,
): Promise<void> {
  const event: ICampaignEvent<'CampaignDayAdvanced'> = {
    sequence,
    campaignId,
    ts: NOW,
    authorPlayerId: 'pid-host',
    type: 'CampaignDayAdvanced',
    scope: 'campaign',
    payload: { newDay: sequence + 1 },
  };
  const result = await appendCampaignCommandBatch(journal(), {
    campaignId,
    commandId: `u20-day-advanced:${campaignId}:${sequence}`,
    events: [event],
    expectedPostStateDigest: null,
  });
  expect(result.kind).toBe('committed');
}

/** The branch store over the test database. */
function branches(): SQLiteEventHistoryBranchStore {
  return new SQLiteEventHistoryBranchStore(getSQLiteService().getDatabase());
}

/** The journal's effective head, read directly through the shared seam. */
function journalHead(campaignId: string) {
  return readEffectiveStreamHead(
    getSQLiteService().getDatabase(),
    branches(),
    campaignStreamRef(campaignId),
  );
}

describe('resolveCampaignLaunchHead reads the journal effective head (U20)', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'u20-launch-head-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'launch-head.db') }).initialize();
  });

  afterEach(async () => {
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it('(c) a second append advances the revision and stales the first head', async () => {
    const record = seedCampaign();
    await appendFirst(record);
    const first = resolveCampaignLaunchHead(
      campaignLaunchHeadPorts(),
      record.campaignId,
    );
    expect(first).toMatchObject({ kind: 'head', revision: 1 });

    await appendDayAdvanced(record.campaignId, 1);
    const second = resolveCampaignLaunchHead(
      campaignLaunchHeadPorts(),
      record.campaignId,
    );

    expect(second).toMatchObject({ kind: 'head', revision: 2 });
    expect(second).toMatchObject({
      revision: journalHead(record.campaignId).revision,
    });
    if (first.kind !== 'head' || second.kind !== 'head') {
      throw new Error('both reads must answer a head');
    }
    expect(second.branchId).toBe(first.branchId);
    expect(second.effectiveGeneration).toBe(first.effectiveGeneration);

    // The launch compares the head a client was handed against this
    // answer: the first head is now refused, the second is current.
    const stream = campaignStreamRef(record.campaignId);
    expect(
      validateExpectedBranchHead(branches(), stream, second.revision, first),
    ).toMatchObject({ kind: 'refused', code: 'STALE_REVISION' });
    expect(
      validateExpectedBranchHead(branches(), stream, second.revision, second),
    ).toMatchObject({ kind: 'current' });
  });
});
