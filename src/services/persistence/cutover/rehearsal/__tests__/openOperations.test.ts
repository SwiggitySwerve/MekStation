/**
 * Audit F2 through the whole rehearsal: a suspended solo battle whose open
 * operation review settlement cannot use must make the rehearsal unclean,
 * in snapshot and journal authority. The valid review stays clean. The
 * rehearsal never writes its sources.
 * @spec openspec/specs/campaign-persistence/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { freshAccess } from '@/lib/campaign/battle/__tests__/soloOperationsFixture';

import {
  archiveDeployment,
  closeArchive,
  enrollArchive,
  openArchive,
} from '../../campaign/__tests__/campaignArchiveFixture';
import { SqliteHistoryIssueCode, SqliteHistoryKind } from '../../histories';
import { rehearseCutover } from '../rehearseCutover';
import { makeCopies } from './rehearsalFixture';

let sample: Awaited<ReturnType<typeof makeCopies>>;
beforeEach(async () => {
  sample = await makeCopies();
});
afterEach(() => sample.dispose());

const sha = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

async function rehearse(mode: 'snapshot' | 'journal', sql?: string) {
  const { input } = sample;
  const access = freshAccess();
  let matchId: string;
  let operation: string;
  let ownerId: string;
  try {
    openArchive(input.campaign);
    enrollArchive(access, mode, 13);
    const { battle } = await archiveDeployment(access, 'pending', [
      'alpha',
      'bravo',
    ]);
    matchId = battle.session.id;
  } finally {
    closeArchive();
  }
  const db = new Database(input.campaign);
  try {
    ({ operation, ownerId } = db
      .prepare(`SELECT r.operation,b.owner_id AS ownerId FROM solo_operation_reviews r
   JOIN solo_battles b ON b.campaign_id=r.campaign_id WHERE b.match_id=?`)
      .get(matchId) as { operation: string; ownerId: string });
    if (sql) db.exec(sql);
  } finally {
    db.close();
  }
  const sources = [input.campaign, input.matches];
  const before = sources.map(sha);
  const { report } = await rehearseCutover(
    { ...input, files: null, browser: null },
    { getAccess: () => access },
  );
  expect(sources.map(sha)).toEqual(before);
  const text = JSON.stringify(report);
  for (const secret of [access.credential, ownerId])
    expect(text).not.toContain(secret);
  if (operation !== '{}') {
    const saved = JSON.parse(operation) as {
      rosterDigest: string;
      scenarioDigest: string;
      opponents: string[];
    };
    for (const secret of [
      saved.rosterDigest,
      saved.scenarioDigest,
      ...saved.opponents,
    ])
      expect(text).not.toContain(secret);
  }
  return { report, id: `${SqliteHistoryKind.SoloBattle}:match/${matchId}` };
}

describe.each(['snapshot', 'journal'] as const)(
  'rehearsal over an open solo operation (%s authority)',
  (mode) => {
    it('keeps a valid open review clean and resumable', async () => {
      const { report } = await rehearse(mode);
      expect(report.blockers).toEqual([]);
      expect(report.clean).toBe(true);
      expect(report.stages.restored.soloResumed).toBe(1);
      expect(report.stages.converted.soloResumed).toBe(1);
    }, 120000);

    it.each([
      [
        'review names another encounter',
        "UPDATE solo_operation_reviews SET operation=json_set(operation,'$.selection.encounterId','not-this-battle') WHERE closed=0",
        SqliteHistoryIssueCode.OperationMismatch,
      ],
      [
        'review is unreadable',
        "UPDATE solo_operation_reviews SET operation='{}' WHERE closed=0",
        SqliteHistoryIssueCode.OperationUnreadable,
      ],
      [
        'review is missing',
        'DELETE FROM solo_operation_reviews WHERE closed=0',
        SqliteHistoryIssueCode.OperationMissing,
      ],
      [
        'encounter names another match',
        "UPDATE encounters SET game_session_id='another-match' WHERE id=(SELECT encounter_id FROM solo_battles)",
        SqliteHistoryIssueCode.LinkageMismatch,
      ],
      [
        'encounter has lost its match',
        'UPDATE encounters SET game_session_id=NULL WHERE id=(SELECT encounter_id FROM solo_battles)',
        SqliteHistoryIssueCode.LinkageMismatch,
      ],
    ])(
      'blocks a suspended battle whose %s',
      async (_label, sql, reason) => {
        const { report, id } = await rehearse(mode, sql);
        expect(report.clean).toBe(false);
        expect(report.activationReady).toBe(false);
        // The history blocks, so recorded-battle checks refuse its continuation.
        expect(report.blockers).toEqual([
          { code: 'sqlite-history', id, reason },
          { code: 'cannot-resume', id: id.split('/')[1] },
        ]);
        expect(report.stages.restored.soloResumed).toBe(0);
        expect(report.stages.converted.soloResumed).toBe(0);
      },
      120000,
    );
  },
);
