/**
 * Copied shared-campaign access, proved after an actual isolated backup
 * and restore. Production owners write the stores; `createSqliteCopyRun`
 * and `restoreSqliteCopyRun` move them; the verifier reads the restored
 * copies only; then the production owners authenticate and refuse
 * against a restored copy. Each negative verifier case changes one copied
 * row or schema object.
 *
 * @spec openspec/planning/CAMPAIGN-HOUSE-RULES.md (Phase 5)
 * @spec openspec/specs/campaign-authority/spec.md
 */
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  grantCampaignMismatchFrame,
  grantParticipantMismatchFrame,
} from '@/lib/campaign/delivery/campaignGrantChannelAuth';
import { verifyCampaignGrantToken } from '@/lib/campaign/grants/campaignGrantToken';
import { issueShareGrant } from '@/lib/campaign/grants/campaignShareService';
import { SQLiteCampaignGrantStore } from '@/lib/campaign/grants/SQLiteCampaignGrantStore';
import { handleCampaignGrantJoin } from '@/lib/multiplayer/server/handleCampaignGrantJoin';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import {
  bindCampaignSessionParticipant,
  isActiveCampaignGm,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import * as sqliteService from '@/services/persistence/SQLiteService';
import {
  fromBase64,
  generateKeyPair,
  toBase64,
} from '@/services/vault/IdentityService';
import { LocalSeatCredentialRepository } from '@/services/vault/LocalSeatCredentialRepository';
import {
  LocalSeatCredentialError,
  LocalSeatCredentialService,
} from '@/services/vault/LocalSeatCredentialService';

import {
  AccessIssueCode,
  type ICopiedAccessReport,
  verifyCopiedAccess,
} from '..';
import { createSqliteCopyRun, restoreSqliteCopyRun } from '../../sqlite';
import {
  AS_OF,
  AS_OF_MS,
  buildAccessStores,
  FORMER_GM,
  GM,
  type IAccessStores,
  OTHER,
  PLAYER_1,
  PLAYER_2,
  REPLICA,
  SESSION,
  SOURCE,
  tokenFor,
} from './accessStores';

jest.mock('@/services/persistence/SQLiteService', () => {
  const actual = jest.requireActual<
    typeof import('@/services/persistence/SQLiteService')
  >('@/services/persistence/SQLiteService');
  return { ...actual, getSQLiteService: jest.fn(actual.getSQLiteService) };
});
const getService = sqliteService.getSQLiteService as jest.MockedFunction<
  typeof sqliteService.getSQLiteService
>;

let dir: string;
let stores: IAccessStores;
let restored: { campaign: string; matches: string };
let caseIndex = 0;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'copied-access-'));
  const sourceDir = path.join(dir, 'source');
  mkdirSync(sourceDir);
  stores = await buildAccessStores(sourceDir);
  const run = await createSqliteCopyRun({
    sources: [
      { label: 'campaign', path: stores.campaignPath },
      { label: 'matches', path: stores.matchPath },
    ],
    destinationDir: path.join(dir, 'backups'),
    quiescence: { writersStopped: true },
  });
  const restore = await restoreSqliteCopyRun({
    runDir: run.runDir,
    targetDir: path.join(dir, 'restored'),
    expectedRunHash: run.runHash,
  });
  expect(restore.databases.map((d) => [d.label, d.differences])).toEqual([
    ['campaign', []],
    ['matches', []],
  ]);
  const byLabel = new Map(restore.databases.map((d) => [d.label, d.path]));
  restored = {
    campaign: byLabel.get('campaign') as string,
    matches: byLabel.get('matches') as string,
  };
}, 120000);

afterAll(() => {
  getService.mockRestore();
  rmSync(dir, { recursive: true, force: true });
});

const fileSha = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

interface ICopies {
  readonly campaign: Database.Database;
  readonly matches: Database.Database;
  readonly files: { readonly campaign: string; readonly matches: string };
  close(): void;
}

/** A fresh copy of the restored files, changed by `mutate`, opened as asked. */
function copyRestored(
  mutate: { campaign?: string; matches?: string } = {},
  readonly = true,
): ICopies {
  const target = path.join(dir, `case-${(caseIndex += 1)}`);
  mkdirSync(target);
  const files = {
    campaign: path.join(target, 'campaign.db'),
    matches: path.join(target, 'matches.db'),
  };
  copyFileSync(restored.campaign, files.campaign);
  copyFileSync(restored.matches, files.matches);
  for (const label of ['campaign', 'matches'] as const) {
    const sql = mutate[label];
    if (!sql) continue;
    const db = new Database(files[label]);
    try {
      db.exec(sql);
    } finally {
      db.close();
    }
  }
  const campaign = new Database(files.campaign, {
    readonly,
    fileMustExist: true,
  });
  const matches = new Database(files.matches, {
    readonly,
    fileMustExist: true,
  });
  return {
    campaign,
    matches,
    files,
    close: () => {
      campaign.close();
      matches.close();
    },
  };
}

function verify(
  mutate: { campaign?: string; matches?: string } = {},
  pick: 'both' | 'campaign' = 'both',
): ICopiedAccessReport {
  const copies = copyRestored(mutate);
  const before = [
    fileSha(copies.files.campaign),
    fileSha(copies.files.matches),
  ];
  getService.mockClear();
  try {
    return verifyCopiedAccess({
      campaign: copies.campaign,
      matches: pick === 'both' ? copies.matches : undefined,
      asOf: AS_OF,
    });
  } finally {
    expect(getService).not.toHaveBeenCalled();
    copies.close();
    expect([
      fileSha(copies.files.campaign),
      fileSha(copies.files.matches),
    ]).toEqual(before);
  }
}

const codes = (report: ICopiedAccessReport) =>
  [...new Set(report.issues.map((issue) => issue.code))].sort();

describe('verifyCopiedAccess on a restored copy', () => {
  it('accepts legitimate active, revoked, expired and historical access', () => {
    const report = verify();
    expect(report.issues).toEqual([]);
    expect(report.clean).toBe(true);
    expect(report.counts).toEqual({
      campaigns: { source: 2, replica: 1 },
      grants: { total: 3, active: 1, revoked: 1, expired: 1 },
      participants: { total: 4, active: 2, revoked: 2, activeGms: 1 },
      cursors: 2,
      seats: { provisioned: 2, active: 1, revoked: 1, operations: 3 },
      sessions: { hosted: 1, withoutMatch: 0 },
    });
    expect(report.absentTables).toEqual([]);
    expect(report.proofHash).toMatch(/^[0-9a-f]{64}$/);
    expect(verify().proofHash).toBe(report.proofHash);
  });

  it('returns no private details', () => {
    const report = verify({
      campaign: `INSERT INTO campaign_grant (grant_id, campaign_id, participant_id,
        issuer_public_key, scopes, issued_at, expires_at, created_at)
        SELECT '${'1'.repeat(32)}', 'camp-gone', participant_id, issuer_public_key,
          scopes, issued_at, expires_at, created_at FROM campaign_grant LIMIT 1;`,
    });
    expect(report.clean).toBe(false);
    const text = JSON.stringify(report);
    for (const secret of [
      stores.secrets.issuerPublicKey,
      stores.secrets.issuerPrivateKey,
      stores.secrets.seatPassword,
      stores.secrets.operatorPassword,
      stores.seatPublicKey,
      stores.hostInstanceId,
      stores.grants.active.grantId,
      '1'.repeat(32),
      'camp-gone',
      SOURCE,
      SESSION,
      GM,
      PLAYER_1,
      'ciphertext',
    ]) {
      expect(text).not.toContain(secret);
    }
    for (const issue of report.issues) {
      expect(Object.keys(issue).sort()).toEqual([
        'code',
        'ref',
        'store',
        'table',
      ]);
      expect(issue.ref).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('treats a missing match store as optional', () => {
    const report = verify({}, 'campaign');
    expect(report.clean).toBe(true);
    expect(report.counts.sessions).toBeNull();
  });

  it('treats a store without access tables as optional', () => {
    const empty = path.join(dir, `empty-${(caseIndex += 1)}.db`);
    const db = new Database(empty);
    db.exec('CREATE TABLE unrelated (id TEXT PRIMARY KEY)');
    db.close();
    const handle = new Database(empty, { readonly: true });
    try {
      const report = verifyCopiedAccess({ campaign: handle, asOf: AS_OF });
      expect(report.clean).toBe(true);
      expect(report.absentTables).toEqual(
        [
          'campaign_grant',
          'campaign_host_instance',
          'campaign_participant_cursor',
          'campaign_session_participant',
          'campaigns',
          'local_seat_credential_operations',
          'local_seat_credentials',
        ].sort(),
      );
    } finally {
      handle.close();
    }
  });

  const otherGrant = (campaignId: string) =>
    `INSERT INTO campaign_grant (grant_id, campaign_id, participant_id,
       issuer_public_key, scopes, issued_at, expires_at, created_at)
     SELECT '${'2'.repeat(32)}', '${campaignId}', participant_id, issuer_public_key,
       scopes, issued_at, expires_at, created_at FROM campaign_grant LIMIT 1;`;

  it.each<[string, { campaign?: string; matches?: string }, AccessIssueCode[]]>(
    [
      [
        'a grant for a missing campaign',
        { campaign: otherGrant('camp-gone') },
        [AccessIssueCode.GrantCampaignMissing],
      ],
      [
        'a grant on a replica',
        { campaign: otherGrant(REPLICA) },
        [AccessIssueCode.GrantCampaignNotSource],
      ],
      [
        'an unreadable grant',
        {
          campaign: `INSERT INTO campaign_grant (grant_id, campaign_id, participant_id,
          issuer_public_key, scopes, issued_at, expires_at, created_at)
          SELECT '${'3'.repeat(32)}', campaign_id, participant_id, issuer_public_key,
            '["not-a-scope"]', issued_at, expires_at, created_at FROM campaign_grant LIMIT 1;`,
        },
        [AccessIssueCode.GrantUnreadable],
      ],
      [
        'a dropped grant guard',
        { campaign: 'DROP TRIGGER campaign_grant_no_delete;' },
        [AccessIssueCode.AccessGuardMissing],
      ],
      [
        'a grant guard replaced by a no-op under its original name',
        {
          campaign: `DROP TRIGGER campaign_grant_no_delete;
            CREATE TRIGGER campaign_grant_no_delete BEFORE DELETE ON campaign_grant
            BEGIN SELECT 1; END;`,
        },
        [AccessIssueCode.AccessGuardChanged],
      ],
      [
        'a non-unique GM index with the original name and key columns',
        {
          campaign: `DROP INDEX idx_campaign_session_single_gm;
            CREATE INDEX idx_campaign_session_single_gm
             ON campaign_session_participant (campaign_id,session_id)
             WHERE seat='gm' AND revoked_at IS NULL;`,
        },
        [AccessIssueCode.AccessGuardChanged],
      ],
      [
        'two active GMs in one session',
        {
          campaign: `DROP INDEX idx_campaign_session_single_gm;
          UPDATE campaign_session_participant SET revoked_at = NULL
          WHERE participant_id = '${FORMER_GM}';`,
        },
        [
          AccessIssueCode.AccessGuardMissing,
          AccessIssueCode.SessionGmDuplicate,
        ],
      ],
      [
        'three active tactical seats',
        {
          campaign: `UPDATE campaign_session_participant SET revoked_at = NULL
          WHERE participant_id = '${PLAYER_2}';
          INSERT INTO campaign_session_participant
            (campaign_id, session_id, participant_id, seat, bound_at)
          VALUES ('${SOURCE}', '${SESSION}', 'principal-player-9', 'player', '2026-12-14T00:00:00.000Z');`,
        },
        [AccessIssueCode.SessionSeatsOverLimit],
      ],
      [
        'a seat for a missing campaign',
        {
          campaign: `INSERT INTO campaign_session_participant
          (campaign_id, session_id, participant_id, seat, bound_at)
          VALUES ('camp-gone', 's-x', 'principal-x', 'player', '2026-12-14T00:00:00.000Z');`,
        },
        [AccessIssueCode.ParticipantCampaignMissing],
      ],
      [
        'a revocation before binding',
        {
          campaign: `UPDATE campaign_session_participant SET revoked_at = '2026-01-01T00:00:00.000Z'
          WHERE participant_id = '${PLAYER_2}';`,
        },
        [AccessIssueCode.ParticipantTimesInvalid],
      ],
      [
        'a missing host instance',
        { campaign: 'DELETE FROM campaign_host_instance;' },
        [AccessIssueCode.HostInstanceMissing],
      ],
      [
        'a source stored under another host',
        {
          campaign: `UPDATE campaigns SET payload = json_set(payload, '$.instanceId', '${'9'.repeat(32)}')
          WHERE id = '${OTHER}';`,
        },
        [AccessIssueCode.SourceInstanceMismatch],
      ],
      [
        'a replica naming this host as its source',
        {
          campaign: `UPDATE campaigns SET payload = json_set(payload, '$.authority.sourceInstanceId',
          (SELECT instance_id FROM campaign_host_instance)) WHERE id = '${REPLICA}';`,
        },
        [AccessIssueCode.ReplicaSelfSourced],
      ],
      [
        'an unreadable campaign authority',
        {
          campaign: `UPDATE campaigns SET payload = json_set(payload, '$.authority.role', 'owner')
          WHERE id = '${OTHER}';`,
        },
        [AccessIssueCode.CampaignAuthorityUnreadable],
      ],
      [
        'a cursor without its grant',
        {
          campaign: `INSERT INTO campaign_participant_cursor (campaign_id, grant_id, participant_id,
          delivery_epoch_id, acked_sequence, updated_at)
          VALUES ('${SOURCE}', '${'4'.repeat(32)}', '${PLAYER_1}', 'epoch-1', 0, '2026-12-14T00:00:00.000Z');`,
        },
        [AccessIssueCode.CursorGrantMissing],
      ],
      [
        'a cursor bound to another participant',
        {
          campaign: `UPDATE campaign_participant_cursor SET participant_id = 'principal-player-9'
          WHERE participant_id = '${PLAYER_1}';`,
        },
        [AccessIssueCode.CursorGrantMismatch],
      ],
      [
        'a revoked seat reactivated without an operation',
        {
          campaign: `UPDATE local_seat_credentials SET revoked_at = NULL
          WHERE seat_id = 'local-seat-2';`,
        },
        [AccessIssueCode.SeatGenerationUnrecorded],
      ],
      [
        'a seat generation without its operation',
        {
          campaign: `DELETE FROM local_seat_credential_operations WHERE operation_id = 'op-seat-1';`,
        },
        [AccessIssueCode.SeatGenerationUnrecorded],
      ],
      [
        'a seat rolled back behind its operations',
        {
          campaign: `UPDATE local_seat_credentials SET generation = 1, revoked_at = NULL
          WHERE seat_id = 'local-seat-2';`,
        },
        [AccessIssueCode.SeatGenerationRegressed],
      ],
      [
        'two seats sharing one device key',
        {
          campaign: `UPDATE local_seat_credentials SET public_key =
          (SELECT public_key FROM local_seat_credentials WHERE seat_id = 'local-seat-1')
          WHERE seat_id = 'local-seat-2';`,
        },
        [AccessIssueCode.SeatKeyShared],
      ],
      [
        'a session hosted for another campaign',
        {
          matches: `UPDATE mp_matches SET meta_json = json_set(meta_json, '$.coopCampaign.campaignId', '${OTHER}');`,
        },
        [AccessIssueCode.SessionCampaignMismatch],
      ],
      [
        'a host who is not the active GM',
        {
          matches: `UPDATE mp_matches SET meta_json = json_set(meta_json, '$.hostPlayerId', '${PLAYER_1}');`,
        },
        [AccessIssueCode.HostGmMismatch],
      ],
    ],
  )('reports %s', (_name, mutate, expected) => {
    const report = verify(mutate);
    expect(codes(report)).toEqual([...expected].sort());
    expect(report.clean).toBe(false);
    expect(report.proofHash).not.toBe(verify().proofHash);
  });
});

describe('production owners on a restored copy', () => {
  let copies: ICopies;
  beforeEach(() => {
    copies = copyRestored({}, false);
    getService.mockImplementation(
      () =>
        ({
          getDatabase: () => copies.campaign,
          initialize: () => undefined,
        }) as unknown as ReturnType<typeof sqliteService.getSQLiteService>,
    );
  });
  afterEach(() => {
    getService.mockReset();
    copies.close();
  });

  const signer = () => ({
    publicKey: stores.secrets.issuerPublicKey,
    privateKey: stores.secrets.issuerPrivateKey,
  });

  it('authenticates an active grant and refuses revoked, expired and later revoked ones', async () => {
    const store = new SQLiteCampaignGrantStore(copies.campaign);
    const { active, revoked, expired } = stores.grants;
    const ok = await verifyCampaignGrantToken(
      await tokenFor(active, signer()),
      store,
      AS_OF_MS,
    );
    expect(ok.ok).toBe(true);
    expect(
      await verifyCampaignGrantToken(
        await tokenFor(revoked, signer()),
        store,
        AS_OF_MS,
      ),
    ).toEqual({ ok: false, reason: 'revoked' });
    expect(
      await verifyCampaignGrantToken(
        await tokenFor(expired, signer()),
        store,
        AS_OF_MS,
      ),
    ).toEqual({ ok: false, reason: 'expired' });
    store.revokeGrant(active.grantId, AS_OF);
    expect(
      await verifyCampaignGrantToken(
        await tokenFor(active, signer()),
        store,
        AS_OF_MS,
      ),
    ).toEqual({ ok: false, reason: 'revoked' });
  });

  it('refuses a token signed on another device', async () => {
    const other = await generateKeyPair();
    const token = await tokenFor(stores.grants.active, {
      publicKey: toBase64(other.publicKey),
      privateKey: toBase64(other.privateKey),
    });
    expect(
      await verifyCampaignGrantToken(
        token,
        new SQLiteCampaignGrantStore(copies.campaign),
        AS_OF_MS,
      ),
    ).toEqual({ ok: false, reason: 'bad-signature' });
  });

  it('refuses a grant presented to another campaign or by another participant', async () => {
    const token = await tokenFor(stores.grants.active, signer());
    const join = async (entryCampaign: string, playerId: string) => {
      const closeTyped = jest.fn();
      await handleCampaignGrantJoin({
        envelope: {
          kind: 'CampaignGrantJoin',
          campaignId: SOURCE,
          grantId: stores.grants.active.grantId,
          token,
          cursor: null,
        },
        entry: { campaignId: entryCampaign },
        matchId: SESSION,
        verifiedPlayerId: playerId,
        cleanupFns: new Set(),
        grantChannel: {
          projectDeps: {
            grantStore: new SQLiteCampaignGrantStore(copies.campaign),
          },
          nowMs: () => AS_OF_MS,
          nowIso: () => AS_OF,
        },
        liveSource: {},
        send: jest.fn(),
        closeTyped,
      } as unknown as Parameters<typeof handleCampaignGrantJoin>[0]);
      return closeTyped.mock.calls[0];
    };
    const crossCampaign = grantCampaignMismatchFrame();
    expect(await join(OTHER, PLAYER_1)).toEqual([
      crossCampaign.code,
      crossCampaign.reason,
    ]);
    const wrongParticipant = grantParticipantMismatchFrame();
    expect(await join(SOURCE, PLAYER_2)).toEqual([
      wrongParticipant.code,
      wrongParticipant.reason,
    ]);
  });

  it('keeps GM authority with the active GM seat and the host binding', () => {
    expect(isActiveCampaignGm(SOURCE, GM)).toBe(true);
    expect(isActiveCampaignGm(SOURCE, FORMER_GM)).toBe(false);
    expect(isActiveCampaignGm(SOURCE, PLAYER_1)).toBe(false);
    expect(isActiveCampaignGm(OTHER, GM)).toBe(false);
    const share = (callerId: string, campaignId = SOURCE) =>
      issueShareGrant(copies.campaign, {
        campaignId,
        callerId,
        participantId: 'principal-new',
        issuerPublicKey: stores.secrets.issuerPublicKey,
        scopes: ['campaign'],
        issuedAt: AS_OF,
        expiresAt: '2027-02-01T00:00:00.000Z',
      });
    expect(share(PLAYER_1)).toEqual({
      kind: 'refused',
      reason: 'not-campaign-gm',
    });
    expect(share(FORMER_GM)).toEqual({
      kind: 'refused',
      reason: 'not-campaign-gm',
    });
    expect(share(GM, REPLICA)).toEqual({
      kind: 'refused',
      reason: 'not-source',
    });
    expect(share(GM).kind).toBe('ok');
    const rebind = (participantId: string) =>
      bindCampaignSessionParticipant({
        campaignId: SOURCE,
        sessionId: SESSION,
        participantId,
        seat: 'gm',
        boundAt: AS_OF,
      }).kind;
    expect(rebind(GM)).toBe('already-bound');
    expect(rebind(PLAYER_1)).toBe('already-bound');
    expect(rebind('principal-intruder')).toBe('gm-seat-taken');
    expect(rebind(FORMER_GM)).toBe('revoked');
  });

  it('mints only from the current device seat with the right credential', async () => {
    const service = new LocalSeatCredentialService({
      repository: new LocalSeatCredentialRepository(() => copies.campaign),
      verifyOperatorPassword: async () => 'denied',
      now: () => AS_OF_MS,
    });
    const minted = await service.mint({
      seatId: 'local-seat-1',
      password: stores.secrets.seatPassword,
    });
    expect(minted.playerId).toBe(
      derivePlayerId(fromBase64(stores.seatPublicKey)),
    );
    const refused = (input: Parameters<typeof service.mint>[0]) =>
      service.mint(input).then(
        () => 'minted',
        (error: unknown) =>
          error instanceof LocalSeatCredentialError ? error.code : 'other',
      );
    expect(
      await refused({ seatId: 'local-seat-1', password: 'wrong-credential' }),
    ).toBe('invalid-credentials');
    expect(
      await refused({
        seatId: 'local-seat-2',
        password: stores.secrets.seatPassword,
      }),
    ).toBe('invalid-credentials');
  });
});
