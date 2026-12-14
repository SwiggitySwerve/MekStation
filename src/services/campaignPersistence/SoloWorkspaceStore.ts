/**
 * Source-only registry for campaign operations. Legacy records have no
 * workspace. Neither a submitted campaign body nor a browser flag can enroll one.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

function installed(db: Database.Database): boolean {
  return Boolean(
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solo_campaign_workspaces'",
      )
      .get(),
  );
}

export function insertSoloWorkspace(
  db: Database.Database,
  campaignId: string,
  ownerId: string,
  digest: string,
): void {
  if (!db.inTransaction)
    throw new Error('Registration requires the creation transaction');
  db.exec(`CREATE TABLE IF NOT EXISTS solo_campaign_workspaces(
   campaign_id TEXT PRIMARY KEY REFERENCES solo_campaign_owners(campaign_id),
   owner_id TEXT UNIQUE NOT NULL REFERENCES solo_campaign_owners(owner_id),
   enrollment_digest TEXT NOT NULL
 )`);
  db.prepare(
    'INSERT INTO solo_campaign_workspaces(campaign_id,owner_id,enrollment_digest) VALUES(?,?,?)',
  ).run(campaignId, ownerId, digest);
}

export function findSoloWorkspace(
  db: Database.Database,
  campaignId: string,
): { ownerId: string; digest: string } | undefined {
  if (!installed(db)) return;
  return db
    .prepare(
      'SELECT owner_id as ownerId, enrollment_digest as digest FROM solo_campaign_workspaces WHERE campaign_id=?',
    )
    .get(campaignId) as { ownerId: string; digest: string } | undefined;
}

export function soloWorkspaceIds(db: Database.Database): ReadonlySet<string> {
  if (!installed(db)) return new Set();
  const ids = db
    .prepare('SELECT campaign_id FROM solo_campaign_workspaces')
    .pluck()
    .all() as string[];
  return new Set(ids);
}
