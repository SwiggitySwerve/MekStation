/**
 * Ownership of the solo campaigns in an import. Exports hold no sign-ins, so
 * without this a solo campaign from another computer could never be opened.
 * The import gives each one a new owner credential: its hash goes into the
 * imported database, the credential itself becomes a cookie of this app.
 *
 * Only the main process calls this, for a file the player picked and
 * confirmed. The server has no request for it. What it leaves alone and why:
 * packages/server/src/lib/campaign/authority/soloAuthority.RULES.md. The
 * credential, hash and cookie must stay what the server reads
 * (SoloCampaignStore.ts, soloCampaignRoute.ts); desktopSoloImport.test.ts
 * there opens an imported campaign to prove it.
 */
import { createHash, randomBytes } from 'crypto';
import * as fs from 'fs/promises';
import { DatabaseSync } from 'node:sqlite';

/** Owner credentials by campaign ID. */
type SoloSignIns = ReadonlyMap<string, string>;

export interface ISoloCookie {
  readonly url: string;
  readonly name: string;
  readonly value: string;
  readonly path: string;
  readonly httpOnly: true;
  readonly sameSite: 'strict';
  readonly expirationDate: number;
}

const SOLO_TABLES = [
  'campaigns',
  'campaign_host_instance',
  'solo_campaign_owners',
  'solo_campaign_workspaces',
];
/** A row for a campaign in any of these means it was played with others. */
const SHARED_TABLES = [
  'campaign_session',
  'campaign_session_participant',
  'campaign_session_force_claim',
];

interface ISoloRow {
  readonly campaignId: string;
  readonly instanceId: string;
  readonly ownerId: string;
  readonly payload: string;
  readonly signedIn: number;
}

/**
 * Solo campaigns of an import that this computer can own, by whether they
 * still need an owner. `replaced` is the database the import takes the place
 * of, or null on a computer without one.
 */
function ownableCampaigns(
  imported: DatabaseSync,
  replaced: DatabaseSync | null,
): { readonly campaignId: string; readonly unowned: boolean }[] {
  if (!SOLO_TABLES.every((table) => hasTable(imported, table))) return [];
  const shared = SHARED_TABLES.filter((table) => hasTable(imported, table)).map(
    (table) =>
      imported.prepare(`SELECT 1 FROM ${table} WHERE campaign_id = ? LIMIT 1`),
  );
  const rows = imported
    .prepare(
      `SELECT o.campaign_id AS campaignId, o.instance_id AS instanceId,
         o.owner_id AS ownerId, c.payload AS payload,
         o.credential_hash IS NOT NULL AS signedIn
       FROM solo_campaign_owners AS o
       JOIN campaigns AS c ON c.id = o.campaign_id
       JOIN solo_campaign_workspaces AS w
         ON w.campaign_id = o.campaign_id AND w.owner_id = o.owner_id
       JOIN campaign_host_instance AS h
         ON h.id = 1 AND h.instance_id = o.instance_id
       ORDER BY o.campaign_id`,
    )
    .all() as unknown as ISoloRow[];
  return rows.flatMap((row) => {
    const { campaignId, signedIn } = row;
    if (shared.some((statement) => statement.get(campaignId))) return [];
    if (!isSoloSource(row)) return [];
    const here = replaced ? standingHere(replaced, row) : 'free';
    if (here === 'taken') return [];
    return [{ campaignId, unowned: !signedIn && here === 'free' }];
  });
}

/** The saved campaign itself says it is played alone and on its own host. */
function isSoloSource({ campaignId, instanceId, payload }: ISoloRow): boolean {
  try {
    const record = JSON.parse(payload);
    return (
      record.campaignId === campaignId &&
      record.instanceId === instanceId &&
      record.authority.role === 'source' &&
      record.body.coopSession === undefined
    );
  } catch {
    return false;
  }
}

/**
 * Who has the campaign on this computer now: nobody (`free`), the same owner
 * with a sign-in that is carried over (`owned`), or anybody else (`taken`).
 */
function standingHere(
  replaced: DatabaseSync,
  { campaignId, instanceId, ownerId }: ISoloRow,
): 'free' | 'owned' | 'taken' {
  const owner = hasTable(replaced, 'solo_campaign_owners')
    ? replaced
        .prepare(
          `SELECT instance_id = ? AND owner_id = ? AS same,
             credential_hash IS NOT NULL AS signedIn
           FROM solo_campaign_owners WHERE campaign_id = ?`,
        )
        .get(instanceId, ownerId, campaignId)
    : undefined;
  if (owner) {
    if (!owner.same) return 'taken';
    return owner.signedIn ? 'owned' : 'free';
  }
  const known =
    hasTable(replaced, 'campaigns') &&
    replaced.prepare('SELECT 1 FROM campaigns WHERE id = ?').get(campaignId);
  return known ? 'taken' : 'free';
}

/** How many solo campaigns of a staged import this computer will own. */
export function countOwnableCampaigns(
  imported: string,
  replaced: string | null,
): number {
  return withDatabases(
    imported,
    replaced,
    true,
    (staged, before) => ownableCampaigns(staged, before).length,
  );
}

/**
 * Gives every ownerless solo campaign of the import an owner on this
 * computer. Call after `carryOverSecrets`, so a sign-in that is already here
 * is never replaced. The credentials are on disk in `signInsFile` before one
 * transaction makes them count, so a run after a crash either finds nothing
 * left to own or starts over.
 */
export async function takeOwnership(
  imported: string,
  replaced: string | null,
  signInsFile: string,
): Promise<void> {
  const unowned = withDatabases(imported, replaced, true, (staged, before) =>
    ownableCampaigns(staged, before)
      .filter((campaign) => campaign.unowned)
      .map(({ campaignId }) => campaignId),
  );
  if (unowned.length === 0) return;
  const signIns: SoloSignIns = new Map(
    unowned.map((id) => [id, randomBytes(32).toString('hex')]),
  );
  await writeSignIns(signInsFile, signIns);
  withDatabases(imported, null, false, (staged) => {
    const own = staged.prepare(
      `UPDATE solo_campaign_owners SET credential_hash = ?
       WHERE campaign_id = ? AND credential_hash IS NULL`,
    );
    staged.exec('BEGIN IMMEDIATE');
    for (const id of unowned) {
      own.run(createHash('sha256').update(signIns.get(id)!).digest(), id);
    }
    staged.exec('COMMIT');
  });
}

/** The cookies that open the campaigns `takeOwnership` took. */
export async function soloCookies(
  signInsFile: string,
  origin: string,
): Promise<ISoloCookie[]> {
  return [...(await readSignIns(signInsFile))].map(
    ([campaignId, credential]) => {
      const path = `/api/campaigns/${encodeURIComponent(campaignId)}/solo`;
      return {
        url: `${origin}${path}`,
        name: 'mekstation-solo',
        value: credential,
        path,
        httpOnly: true,
        sameSite: 'strict',
        expirationDate: Math.floor(Date.now() / 1000) + 31_536_000,
      };
    },
  );
}

async function readSignIns(file: string): Promise<SoloSignIns> {
  try {
    return new Map(
      JSON.parse(await fs.readFile(file, 'utf8')) as [string, string][],
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Map();
    throw error;
  }
}

/** Complete or absent: a half-written file would lose a credential in use. */
async function writeSignIns(file: string, signIns: SoloSignIns): Promise<void> {
  const handle = await fs.open(`${file}.tmp`, 'w', 0o600);
  try {
    await handle.writeFile(JSON.stringify([...signIns]));
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(`${file}.tmp`, file);
}

function withDatabases<T>(
  imported: string,
  replaced: string | null,
  readOnly: boolean,
  use: (imported: DatabaseSync, replaced: DatabaseSync | null) => T,
): T {
  const staged = new DatabaseSync(imported, { readOnly });
  let before: DatabaseSync | null = null;
  try {
    if (replaced) {
      before = new DatabaseSync(replaced, { readOnly: true, timeout: 5000 });
    }
    return use(staged, before);
  } finally {
    before?.close();
    staged.close();
  }
}

function hasTable(database: DatabaseSync, table: string): boolean {
  return Boolean(
    database
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table),
  );
}
