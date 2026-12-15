/**
 * References in auxiliary stores can outlive the campaign and every
 * journal stream. Rehearsal must still identify the missing owner.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';

import { freshAccess } from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { SQLiteCampaignGrantStore } from '@/lib/campaign/grants/SQLiteCampaignGrantStore';
import { insertReplacementReceipt } from '@/lib/multiplayer/server/history/CoordinatedOutcomeCorrectionTarget.steps';

import {
  archiveDeployment,
  closeArchive,
  enrollArchive,
  openArchive,
} from '../../campaign/__tests__/campaignArchiveFixture';
import { rehearseCutover } from '../rehearseCutover';
import { makeCopies } from './rehearsalFixture';

let sample: Awaited<ReturnType<typeof makeCopies>>;
beforeEach(async () => {
  sample = await makeCopies();
});
afterEach(() => sample.dispose());

const participant = 'private-participant';
const at = '2026-01-02T00:00:00.000Z';
const retained = {
  campaign_combat_outcome_replacement(
    db: Database.Database,
    campaignId: string,
  ) {
    insertReplacementReceipt(db, {
      outcomeId: 'private-outcome-' + campaignId,
      outcomeVersion: 2,
      campaignId,
      candidateBranchId: 'private-branch',
      commandId: 'private-command-' + campaignId,
      firstStreamRevision: 1,
      lastStreamRevision: 2,
      recordedAt: at,
    });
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
    /private-(?:participant|issuer|grant|marker|fingerprint|command|branch|outcome)/,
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
