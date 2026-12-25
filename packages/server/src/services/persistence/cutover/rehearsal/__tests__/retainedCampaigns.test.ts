/**
 * References in auxiliary stores can outlive the campaign and every
 * journal stream. Rehearsal must still identify the missing owner.
 */
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';

import { freshAccess } from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { generateOpaqueGrantId } from '@/lib/campaign/grants/campaignGrantGuards';
import { SQLiteCampaignGrantStore } from '@/lib/campaign/grants/SQLiteCampaignGrantStore';
import {
  CAMPAIGN_REPLICA_STREAM_TYPE,
  campaignReplicaStreamId,
} from '@/lib/campaign/replica/campaignReplicaTypes';
import { CAMPAIGN_STREAM_TYPE } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteActionAuditRepository } from '@/lib/events/audit/SQLiteActionAuditRepository';
import { generateOpaqueEpochId } from '@/lib/multiplayer/server/delivery/deliveryEpochGuards';
import { SQLiteDeliveryEpochStore } from '@/lib/multiplayer/server/delivery/SQLiteDeliveryEpochStore';
import { persistMatchLog } from '@/services/matchLog/MatchLogService';
import { GameSide } from '@/types/gameplay';
import {
  createGameSession,
  endGame,
  hydrateGameSessionFromEvents,
  startGame,
} from '@/utils/gameplay/gameSession';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';

import {
  archiveDeployment,
  closeArchive,
  enrollArchive,
  openArchive,
} from '../../campaign/__tests__/campaignArchiveFixture';
import { CAMPAIGN, ordinaryOpening } from '../../links/__tests__/linkStores';
import { rehearseCutover } from '../rehearseCutover';
import { makeCopies } from './rehearsalFixture';

let sample: Awaited<ReturnType<typeof makeCopies>>;
beforeEach(async () => {
  sample = await makeCopies();
});
afterEach(() => sample.dispose());

const participant = 'private-participant';
const at = '2026-01-02T00:00:00.000Z';

function writeEpoch(
  db: Database.Database,
  streamType: string,
  streamId: string,
  generation = 1,
) {
  const epoch = generateOpaqueEpochId();
  db.prepare(
    `INSERT INTO delivery_epoch (delivery_epoch_id, principal_id,
       campaign_session_id, participant_id, membership_revision, stream_type,
       stream_id, projector_version, effective_generation, created_at)
     VALUES (?, 'private-principal', 'private-session', ?, 7, ?, ?, 1, ?, ?)`,
  ).run(epoch, participant, streamType, streamId, generation, at);
  return epoch;
}

const retained = {
  campaign_unit_assignment(db: Database.Database, id: string) {
    db.prepare(
      "INSERT INTO campaign_unit_assignment (campaign_id, unit_id, digest) VALUES (?, 'private-unit', ?)",
    ).run(id, 'b'.repeat(64));
  },
  delivery_epoch(db: Database.Database, id: string) {
    writeEpoch(db, CAMPAIGN_STREAM_TYPE, id);
  },
  delivery_generation(db: Database.Database, id: string) {
    new SQLiteDeliveryEpochStore(db, () => at).bumpGeneration(
      'private-session',
      CAMPAIGN_STREAM_TYPE,
      id,
    );
  },
  campaign_combat_outcome_replacement(
    db: Database.Database,
    campaignId: string,
  ) {
    db.exec(`CREATE TABLE IF NOT EXISTS campaign_combat_outcome_replacement (
      outcome_id TEXT NOT NULL, outcome_version INTEGER NOT NULL,
      campaign_id TEXT NOT NULL, candidate_branch_id TEXT NOT NULL,
      command_id TEXT NOT NULL, first_stream_revision INTEGER NOT NULL,
      last_stream_revision INTEGER NOT NULL, recorded_at TEXT NOT NULL,
      PRIMARY KEY (outcome_id, outcome_version))`);
    db.prepare(
      `INSERT INTO campaign_combat_outcome_replacement
       VALUES (?, 2, ?, 'private-branch', ?, 1, 2, ?)`,
    ).run(
      'private-outcome-' + campaignId,
      campaignId,
      'private-command-' + campaignId,
      at,
    );
  },
  campaign_grant(db: Database.Database, campaignId: string) {
    new SQLiteCampaignGrantStore(db).issueGrant({
      campaignId,
      participantId: participant,
      issuerPublicKey: 'private-issuer',
      scopes: ['campaign'],
      issuedAt: at,
      expiresAt: '2026-02-01T00:00:00.000Z',
    });
  },
  campaign_participant_cursor(db: Database.Database, id: string) {
    db.prepare(
      `INSERT INTO campaign_participant_cursor
       (campaign_id, grant_id, participant_id, delivery_epoch_id, acked_sequence, updated_at)
       VALUES (?, 'private-grant', ?, 'epoch', 1, ?)`,
    ).run(id, participant, at);
  },
  campaign_public_applied_view(db: Database.Database, id: string) {
    db.prepare(
      `INSERT INTO campaign_public_applied_view
       (campaign_id, session_id, participant_id, branch_id, effective_generation,
        acknowledged_journal_cut, viewer_authority_fingerprint, receipt_id, applied_at)
       VALUES (?, 'session', ?, 'root', 1, 1, 'private-fingerprint', 'receipt', ?)`,
    ).run(id, participant, at);
  },
  campaign_authority_migration(db: Database.Database, id: string) {
    db.prepare(
      'INSERT INTO campaign_authority_migration(campaign_id, payload) VALUES (?, ?)',
    ).run(id, JSON.stringify({ campaignId: id, note: 'private-marker' }));
  },
};

async function inspect(access?: ReturnType<typeof freshAccess>) {
  const { input } = sample;
  const before = readFileSync(input.campaign);
  const { report } = await rehearseCutover(
    {
      ...input,
      browser: null,
      matches: null,
      files: null,
    },
    access ? { getAccess: () => access } : {},
  );
  expect(readFileSync(input.campaign).equals(before)).toBe(true);
  expect(JSON.stringify(report)).not.toMatch(
    /private-(?:principal|session|participant|issuer|grant|marker|fingerprint|command|branch|outcome|unit)/,
  );
  return report;
}

it.each(Object.entries(retained))(
  'identifies each missing campaign when only %s survives',
  async (table, write) => {
    const ids = ['lost-east', 'lost-west'];
    const db = new Database(sample.input.campaign);
    try {
      for (const id of ids) write(db, id);
    } finally {
      db.close();
    }
    const report = await inspect();
    expect(report.campaigns).toEqual([]);
    expect(
      report.blockers.filter((b) => b.code === 'missing-campaign'),
    ).toEqual(
      ids.map((id) => ({ code: 'missing-campaign', id, reason: table })),
    );
    expect(report.clean).toBe(false);
    expect(report.activationReady).toBe(false);
  },
);

it.each([CAMPAIGN_STREAM_TYPE, CAMPAIGN_REPLICA_STREAM_TYPE])(
  'blocks a lone %s journal batch without any events or heads',
  async (type) => {
    const id = 'missing-batch-owner';
    const grant = generateOpaqueGrantId();
    const replica = type === CAMPAIGN_REPLICA_STREAM_TYPE;
    const db = new Database(sample.input.campaign);
    try {
      db.prepare(
        `INSERT INTO event_journal_batches (command_id, command_digest,
          canonicalizer_version, stream_type, stream_id, branch_id, event_count,
          first_stream_revision, last_stream_revision, first_commit_position,
          last_commit_position, recorded_at)
        VALUES ('private-command', ?, 1, ?, ?, 'root', 1, 1, 1, 1, 1, ?)`,
      ).run(
        'f'.repeat(64),
        type,
        replica ? campaignReplicaStreamId(id, grant) : id,
        at,
      );
    } finally {
      db.close();
    }
    const report = await inspect();
    expect(report.blockers).toContainEqual({
      code: 'missing-campaign',
      id,
      reason: replica ? CAMPAIGN_REPLICA_STREAM_TYPE : 'campaign-journal',
    });
    expect(report.blockers).toContainEqual(
      expect.objectContaining({
        code: 'sqlite-history',
        reason: 'journal-unverified',
      }),
    );
    expect(JSON.stringify(report)).not.toContain(grant);
    expect(report.activationReady).toBe(false);
  },
);

it('blocks a journal that lost every stream after the last commit', async () => {
  const db = new Database(sample.input.campaign);
  try {
    db.exec('UPDATE event_journal_store_state SET last_commit_position = 1');
  } finally {
    db.close();
  }
  const report = await inspect();
  expect(report.blockers).toEqual([
    {
      code: 'sqlite-history',
      id: 'campaign-journal',
      reason: 'journal-unverified',
    },
  ]);
  expect(report.activationReady).toBe(false);
});

it('names a campaign referenced by a saved battle report alone', async () => {
  openArchive(sample.input.campaign);
  try {
    const first = ordinaryOpening();
    const active = startGame(
      hydrateGameSessionFromEvents(first.gameId, [first]),
      GameSide.Player,
    );
    const report = derivePostBattleReport(
      endGame(active, GameSide.Opponent, 'concede'),
    );
    persistMatchLog(report);
  } finally {
    closeArchive();
  }
  const report = await inspect();
  expect(report.blockers).toEqual([
    { code: 'missing-campaign', id: CAMPAIGN, reason: 'match_logs' },
  ]);
});

it('accepts a completed standalone report without requiring a campaign', async () => {
  openArchive(sample.input.campaign);
  try {
    const session = createGameSession(
      {
        mapRadius: 8,
        turnLimit: 20,
        victoryConditions: ['elimination'],
        optionalRules: [],
        seed: 37,
      },
      [],
      { id: 'standalone' },
    );
    const active = startGame(session, GameSide.Player);
    persistMatchLog(
      derivePostBattleReport(endGame(active, GameSide.Opponent, 'concede')),
    );
  } finally {
    closeArchive();
  }
  const report = await inspect();
  expect(report.blockers).toEqual([]);
  expect(report.activationReady).toBe(true);
});

it('never publishes a campaign ID taken from a malformed match report', async () => {
  const db = new Database(sample.input.campaign);
  try {
    db.prepare(`INSERT INTO match_logs (id, version, winner, reason, turn_count, payload, created_at)
      VALUES ('report', 1, 'draw', 'aborted', 1, ?, 1)`).run(
      JSON.stringify({
        version: 1,
        matchId: 'report',
        log: [
          {
            ...ordinaryOpening('report'),
            payload: { config: { campaignId: 'private-marker' } },
          },
        ],
      }),
    );
  } finally {
    db.close();
  }
  const report = await inspect();
  expect(report.blockers).toEqual([
    { code: 'sqlite-link', id: 'match_logs', reason: 'unparseable-record' },
  ]);
});

it('keeps a replica delivery reference distinct from the private grant', async () => {
  const db = new Database(sample.input.campaign);
  const grant = generateOpaqueGrantId();
  try {
    writeEpoch(
      db,
      CAMPAIGN_REPLICA_STREAM_TYPE,
      campaignReplicaStreamId('replica-owner', grant),
    );
    writeEpoch(db, CAMPAIGN_REPLICA_STREAM_TYPE, 'bad-key#' + grant + '#x');
  } finally {
    db.close();
  }
  const report = await inspect();
  expect(report.blockers).toEqual(
    expect.arrayContaining([
      {
        code: 'missing-campaign',
        id: 'replica-owner',
        reason: 'delivery_epoch',
      },
      {
        code: 'sqlite-link',
        id: 'delivery_epoch',
        reason: 'unparseable-record',
      },
    ]),
  );
  expect(JSON.stringify(report)).not.toContain(grant);
});

it('names a remaining campaign entity reference when its event was lost', async () => {
  const db = new Database(sample.input.campaign);
  try {
    db.pragma('foreign_keys = OFF');
    db.exec(`INSERT INTO event_journal_entity_refs (event_id, commit_position, entity_type, entity_id, role)
      VALUES ('private-command', 1, 'campaign', 'ref-owner', 'subject')`);
  } finally {
    db.close();
  }
  const report = await inspect();
  expect(report.blockers).toContainEqual({
    code: 'missing-campaign',
    id: 'ref-owner',
    reason: 'event_journal_entity_refs',
  });
});

it('reports each campaign delivery source once and keeps the epoch private', async () => {
  const db = new Database(sample.input.campaign);
  const id = 'lost-owner';
  let epoch: string;
  try {
    epoch = writeEpoch(db, CAMPAIGN_STREAM_TYPE, id);
    retained.delivery_generation(db, id);
    writeEpoch(db, CAMPAIGN_STREAM_TYPE, id, 2);
  } finally {
    db.close();
  }
  const report = await inspect();
  expect(report.blockers).toEqual([
    { code: 'missing-campaign', id, reason: 'delivery_epoch' },
    { code: 'missing-campaign', id, reason: 'delivery_generation' },
  ]);
  expect(JSON.stringify(report)).not.toContain(epoch);
  expect(report.activationReady).toBe(false);
});

it('does not treat another stream type as a campaign', async () => {
  const db = new Database(sample.input.campaign);
  try {
    writeEpoch(db, 'match', 'unrelated');
    new SQLiteDeliveryEpochStore(db, () => at).bumpGeneration(
      'private-session',
      'match',
      'unrelated',
    );
  } finally {
    db.close();
  }
  const report = await inspect();
  expect(report.blockers).toEqual([]);
  expect(report.activationReady).toBe(true);
});

it('names only committed campaign actions, never a rejected request', async () => {
  const db = new Database(sample.input.campaign);
  try {
    const repo = new SQLiteActionAuditRepository(db);
    const action = {
      campaignSessionId: 'private-session',
      matchId: null,
      streamType: CAMPAIGN_STREAM_TYPE,
      commandDigest: 'a'.repeat(64),
      actor: {
        principalId: 'private-principal',
        participantId: participant,
        role: 'gm' as const,
      },
      correlationId: null,
      createdAt: at,
    };
    repo.recordLifecycle({
      ...action,
      commandId: 'private-command-accepted',
      streamId: 'accepted',
      lifecycleState: 'accepted',
      safeReasonCode: null,
      committedFirstRevision: 1,
      committedLastRevision: 1,
      committedEventCount: 1,
    });
    repo.recordLifecycle({
      ...action,
      commandId: 'private-command-rejected',
      streamId: 'never-existed',
      lifecycleState: 'rejected',
      safeReasonCode: 'command-rejected',
      committedFirstRevision: null,
      committedLastRevision: null,
      committedEventCount: null,
    });
  } finally {
    db.close();
  }
  const report = await inspect();
  expect(report.blockers.filter((b) => b.code === 'missing-campaign')).toEqual([
    { code: 'missing-campaign', id: 'accepted', reason: 'action_audit' },
  ]);
  expect(JSON.stringify(report)).not.toContain('never-existed');
});

it('names only the evidence table when the campaign ID is blank', async () => {
  const db = new Database(sample.input.campaign);
  try {
    retained.campaign_combat_outcome_replacement(db, ' ');
  } finally {
    db.close();
  }
  const report = await inspect();
  expect(report.blockers).toEqual([
    {
      code: 'sqlite-link',
      id: 'campaign_combat_outcome_replacement',
      reason: 'unparseable-record',
    },
  ]);
  expect(report.activationReady).toBe(false);
});

it('checks closed reviews and staging evidence even when the operation is no longer open', async () => {
  const access = freshAccess();
  const db = openArchive(sample.input.campaign);
  try {
    enrollArchive(access, 'snapshot', 13);
    await archiveDeployment(access, 'pending', ['alpha', 'bravo']);
    // Retain a closed review and its evidence while losing their owner.
    db.pragma('foreign_keys = OFF');
    db.exec(`
      UPDATE solo_operation_reviews SET campaign_id='lost-review', closed=1;
      UPDATE solo_operation_staging SET campaign_id='lost-staging';
    `);
  } finally {
    closeArchive();
  }
  const report = await inspect(access);
  expect(report.blockers).toEqual(
    expect.arrayContaining([
      {
        code: 'missing-campaign',
        id: 'lost-review',
        reason: 'solo_operation_reviews',
      },
      {
        code: 'missing-campaign',
        id: 'lost-staging',
        reason: 'solo_operation_staging',
      },
    ]),
  );
  expect(report.activationReady).toBe(false);
}, 30000);
