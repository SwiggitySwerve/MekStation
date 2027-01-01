/**
 * The live co-op host's "saved-through" revision (row 2.3.61): the log
 * revision the campaign's saved row includes, stamped on the baseline a
 * (re)connecting host folds, so a host whose row lags the server log reads
 * "Unsaved changes" after a full reload.
 *
 * The real item route, real SQLite on a temp file, real Ed25519 bearers and a
 * live host in the shared CampaignHostRegistry, as the live-write suite uses.
 * The baseline is the one `joinMember` delivers, the frame the host surface
 * folds on (re)connect.
 *
 * - Snapshot authority: a co-op command moves the log, not the row, so the
 *   baseline reports the row behind until a host save that carried the
 *   command's revision lands.
 * - Journal-native: every command rewrites the row in its append
 *   transaction (U35e), so the baseline reports the row current.
 */

import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
  type ICampaignHostRegistryEntry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { saveCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';

import {
  bearerOf,
  callId,
  createJournalNative,
  disjointCampaign,
  envelopeOf,
  intentOf,
  mintIdentity,
  storedRow,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';

const ROOM = 'ABC234';

let hostBearer: Awaited<ReturnType<typeof bearerOf>>;

/**
 * A snapshot-authority campaign: a saved record with no journal-native
 * marker. The PUT create writes the genesis and the marker (the journal
 * flag is on), so the record is written directly, as a pre-cutover
 * campaign's was.
 */
async function createSnapshotAuthority(
  campaignId: string,
): Promise<SerializedCampaign> {
  const saved = saveCampaign(envelopeOf(disjointCampaign(campaignId), 1), 0);
  if (saved.kind !== 'ok') throw new Error(saved.kind);
  return saved.record;
}

function registerHost(
  record: SerializedCampaign,
  matchId: string,
): Promise<ICampaignHostRegistryEntry> {
  return getCampaignHostRegistry().register(matchId, {
    campaignId: record.campaignId,
    hostPlayerId: hostBearer.playerId,
    roomCode: ROOM,
    state: authoritativeStateFromSerializedCampaign(record),
  });
}

/** The revision and saved-through the baseline a (re)connecting host folds carries. */
async function baselineOf(entry: ICampaignHostRegistryEntry): Promise<{
  readonly revision?: number;
  readonly savedThrough?: number;
  readonly rowFollowsLog?: boolean;
}> {
  const joined = await entry.syncSession.joinMember(() => undefined);
  joined.disconnect();
  const baseline = joined
    .delivered[0] as ICampaignEvent<'CampaignSnapshotPublished'>;
  return {
    revision: baseline.payload.revision,
    savedThrough: baseline.payload.savedThrough,
    rowFollowsLog: baseline.payload.rowFollowsLog,
  };
}

async function spend(
  entry: ICampaignHostRegistryEntry,
  intentId: string,
): Promise<void> {
  const outcome = await entry.host.applyHostIntent(
    intentOf(entry.host.campaignId, intentId, 'SpendFunds', {
      amount: 1_000,
      reason: 'repairs',
    }),
  );
  expect(outcome.ok).toBe(true);
}

/** The host's whole-campaign save of `record`, as its persistence store sends it. */
function hostPut(
  record: SerializedCampaign,
  extra: Record<string, unknown>,
  baseVersion = record.version,
): ReturnType<typeof callId> {
  return callId(
    'PUT',
    record.campaignId,
    {
      envelope: { ...record, version: baseVersion + 1 },
      baseVersion,
      ...extra,
    },
    hostBearer.wire,
  );
}

describe('2.3.61 a live co-op host stamps the revision its saved row includes on the baseline', () => {
  useTempCampaignDatabase('coop-saved-through-');

  beforeAll(async () => {
    hostBearer = await bearerOf(await mintIdentity('saved-through-host'));
  });

  afterEach(() => {
    _resetCampaignHostRegistry();
  });

  it('(st1) snapshot authority: a committed command puts the log ahead of the row until a host save carrying its revision lands', async () => {
    const record = await createSnapshotAuthority('st-snapshot');
    const entry = await registerHost(record, 'match-st-snapshot');
    const opened = await baselineOf(entry);

    await spend(entry, 'st1-spend');
    const afterCommit = await baselineOf(entry);
    const rowVersionAfterCommit = storedRow('st-snapshot').version;

    const saved = await hostPut(record, { foldSequence: 1 });
    const afterSave = await baselineOf(entry);

    expect({
      opened,
      afterCommit,
      rowVersionAfterCommit,
      saveStatus: saved.status,
      afterSave,
    }).toEqual({
      opened: { revision: 0, savedThrough: 0, rowFollowsLog: false },
      afterCommit: { revision: 1, savedThrough: 0, rowFollowsLog: false },
      rowVersionAfterCommit: record.version,
      saveStatus: 200,
      afterSave: { revision: 1, savedThrough: 1, rowFollowsLog: false },
    });
  });

  it('(st2) snapshot authority: saved-through is what the PUT says its envelope holds, never past the log head', async () => {
    const record = await createSnapshotAuthority('st-clamp');
    const entry = await registerHost(record, 'match-st-clamp');
    await spend(entry, 'st2-spend-a');
    await spend(entry, 'st2-spend-b');

    const older = await hostPut(record, { foldSequence: 1 });
    const afterOlder = await baselineOf(entry);
    const ahead = await hostPut(older.json as unknown as SerializedCampaign, {
      foldSequence: 99,
    });
    const afterAhead = await baselineOf(entry);

    expect({
      statuses: [older.status, ahead.status],
      afterOlder,
      afterAhead,
    }).toEqual({
      statuses: [200, 200],
      afterOlder: { revision: 2, savedThrough: 1, rowFollowsLog: false },
      afterAhead: { revision: 2, savedThrough: 2, rowFollowsLog: false },
    });
  });

  it('(st3) snapshot authority: a save without a fold sequence, or one refused, leaves saved-through where it was', async () => {
    const record = await createSnapshotAuthority('st-unchanged');
    const entry = await registerHost(record, 'match-st-unchanged');
    await spend(entry, 'st3-spend');

    const plain = await hostPut(record, {});
    const afterPlain = await baselineOf(entry);
    const stale = await hostPut(record, { foldSequence: 1 }, record.version);
    const afterStale = await baselineOf(entry);

    expect({
      statuses: [plain.status, stale.status],
      afterPlain,
      afterStale,
    }).toEqual({
      statuses: [200, 409],
      afterPlain: { revision: 1, savedThrough: 0, rowFollowsLog: false },
      afterStale: { revision: 1, savedThrough: 0, rowFollowsLog: false },
    });
  });

  it('(st4) journal-native: a committed command rewrites the row, so the baseline reports it current with no save', async () => {
    const { record } = await createJournalNative('st-journal');
    const entry = await registerHost(record, 'match-st-journal');
    const opened = await baselineOf(entry);

    await spend(entry, 'st4-spend');
    const afterCommit = await baselineOf(entry);

    expect(storedRow('st-journal').version).toBe(record.version + 1);
    expect(opened.savedThrough).toBe(opened.revision);
    expect([opened.rowFollowsLog, afterCommit.rowFollowsLog]).toEqual([
      true,
      true,
    ]);
    expect(afterCommit.revision).toBe((opened.revision ?? 0) + 1);
    expect(afterCommit.savedThrough).toBe(afterCommit.revision);
  });

  it('(st5) a fold sequence that is not a non-negative integer is refused 400 and writes nothing', async () => {
    const record = await createSnapshotAuthority('st-invalid');
    await registerHost(record, 'match-st-invalid');

    const answers = await Promise.all(
      [-1, 1.5, '1'].map((foldSequence) => hostPut(record, { foldSequence })),
    );

    expect(answers.map((answer) => answer.status)).toEqual([400, 400, 400]);
    expect(storedRow('st-invalid').version).toBe(record.version);
  });
});
