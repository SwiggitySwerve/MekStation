/**
 * Disposable campaign and match stores for the copied-access proof. The
 * production owners write every access record: `SQLiteService` runs the
 * migration ladder, `getOrCreateHostInstanceId` mints the host,
 * `SQLiteCampaignGrantStore` issues and revokes grants,
 * `CampaignSessionParticipantStore` binds and revokes seats,
 * `LocalSeatCredentialService` provisions and revokes device seat
 * credentials, and `DurableMatchStore` records the campaign session's
 * host. Campaign envelopes and the delivery cursor are plain rows that
 * satisfy their constraints, because their owners write them only
 * through a full campaign or delivery flow.
 *
 * Every key and password is generated per run and never written to a
 * receipt.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { randomBytes } from 'node:crypto';
import path from 'node:path';

import type { ICampaignGrant } from '@/lib/campaign/grants/ICampaignGrantStore';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import { signCampaignGrantToken } from '@/lib/campaign/grants/campaignGrantToken';
import { SQLiteCampaignGrantStore } from '@/lib/campaign/grants/SQLiteCampaignGrantStore';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  bindCampaignSessionParticipant,
  revokeCampaignSessionParticipant,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { generateKeyPair, toBase64 } from '@/services/vault/IdentityService';
import { LocalSeatCredentialRepository } from '@/services/vault/LocalSeatCredentialRepository';
import { LocalSeatCredentialService } from '@/services/vault/LocalSeatCredentialService';

export const AT = '2026-12-14T00:00:00.000Z';
export const AS_OF = '2026-12-20T00:00:00.000Z';
export const AS_OF_MS = Date.parse(AS_OF);
export const LATER = '2027-01-31T00:00:00.000Z';
export const SOURCE = 'camp-a';
export const OTHER = 'camp-b';
export const REPLICA = 'camp-r';
export const SESSION = 'match-session-a';
export const GM = 'principal-gm-1';
export const FORMER_GM = 'principal-gm-0';
export const PLAYER_1 = 'principal-player-1';
export const PLAYER_2 = 'principal-player-2';
export const PLAYER_3 = 'principal-player-3';
const REMOTE_HOST = 'f'.repeat(32);

export interface IAccessSecrets {
  readonly issuerPublicKey: string;
  readonly issuerPrivateKey: string;
  readonly seatPassword: string;
  readonly operatorPassword: string;
}

export interface IAccessGrants {
  readonly active: ICampaignGrant;
  readonly revoked: ICampaignGrant;
  readonly expired: ICampaignGrant;
}

export interface IAccessStores {
  readonly campaignPath: string;
  readonly matchPath: string;
  readonly hostInstanceId: string;
  readonly grants: IAccessGrants;
  readonly secrets: IAccessSecrets;
  readonly seatPublicKey: string;
}

function envelope(campaignId: string, authority: unknown, host: string) {
  return {
    schemaVersion: 2,
    campaignId,
    savedAt: AT,
    originDeviceId: 'device-1',
    version: 1,
    instanceId: host,
    authority,
    body: { id: campaignId, name: 'Fixture' },
  };
}

function insertCampaign(
  db: ReturnType<ReturnType<typeof getSQLiteService>['getDatabase']>,
  campaignId: string,
  payload: unknown,
): void {
  db.prepare(
    `INSERT INTO campaigns (id, version, schema_version, name, faction_id, campaign_date,
       balance, saved_at, origin_device_id, payload)
     VALUES (?, 1, 2, 'Fixture', 'mercenary', ?, 0, ?, 'device-1', ?)`,
  ).run(campaignId, AT, AT, JSON.stringify(payload));
}

function sessionMeta(): IMatchMeta {
  return {
    matchId: SESSION,
    hostPlayerId: GM,
    playerIds: [GM, PLAYER_1, PLAYER_2],
    sideAssignments: [],
    status: 'lobby',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 8, turnLimit: 20 },
    coopCampaign: { campaignId: SOURCE, state: {} },
  } as unknown as IMatchMeta;
}

function bind(
  participantId: string,
  seat: 'gm' | 'player',
  campaignId = SOURCE,
) {
  const result = bindCampaignSessionParticipant({
    campaignId,
    sessionId: SESSION,
    participantId,
    seat,
    boundAt: AT,
  });
  if (result.kind !== 'bound')
    throw new Error(`fixture bind refused: ${result.kind}`);
}

async function seatCredentials(secrets: IAccessSecrets): Promise<string> {
  const service = new LocalSeatCredentialService({
    repository: new LocalSeatCredentialRepository(),
    verifyOperatorPassword: async (password) =>
      password === secrets.operatorPassword ? 'ok' : 'denied',
    now: () => Date.parse(AT),
  });
  const write = (seatId: 'local-seat-1' | 'local-seat-2', op: string) => ({
    operatorPassword: secrets.operatorPassword,
    seatId,
    expectedGeneration: 0,
    operationId: op,
  });
  await service.provision({
    ...write('local-seat-1', 'op-seat-1'),
    password: secrets.seatPassword,
    label: 'Seat One',
  });
  await service.provision({
    ...write('local-seat-2', 'op-seat-2'),
    password: secrets.seatPassword,
    label: 'Seat Two',
  });
  await service.revoke({
    ...write('local-seat-2', 'op-seat-2-revoke'),
    expectedGeneration: 1,
  });
  const seat = new LocalSeatCredentialRepository().get('local-seat-1');
  if (!seat) throw new Error('fixture seat missing');
  return seat.publicKey;
}

/** Builds both stores once, closes every handle and returns the files. */
export async function buildAccessStores(dir: string): Promise<IAccessStores> {
  const campaignPath = path.join(dir, 'campaign.db');
  const matchPath = path.join(dir, 'matches.db');
  const issuer = await generateKeyPair();
  const secrets: IAccessSecrets = {
    issuerPublicKey: toBase64(issuer.publicKey),
    issuerPrivateKey: toBase64(issuer.privateKey),
    seatPassword: randomBytes(18).toString('base64'),
    operatorPassword: randomBytes(18).toString('base64'),
  };
  resetSQLiteService();
  const service = getSQLiteService({ path: campaignPath });
  service.initialize();
  const db = service.getDatabase();
  let match: DurableMatchStore | undefined;
  try {
    const hostInstanceId = getOrCreateHostInstanceId(db);
    insertCampaign(
      db,
      SOURCE,
      envelope(SOURCE, { role: 'source' }, hostInstanceId),
    );
    insertCampaign(
      db,
      OTHER,
      envelope(OTHER, { role: 'source' }, hostInstanceId),
    );
    insertCampaign(
      db,
      REPLICA,
      envelope(
        REPLICA,
        {
          role: 'replica',
          sourceInstanceId: REMOTE_HOST,
          grantId: 'e'.repeat(32),
          scopes: ['campaign'],
        },
        hostInstanceId,
      ),
    );
    db.prepare(
      'INSERT INTO campaign_session (campaign_id, session_id) VALUES (?, ?)',
    ).run(SOURCE, SESSION);

    // A former GM, revoked, then the current GM and two players, one revoked.
    bind(FORMER_GM, 'gm');
    revokeCampaignSessionParticipant({
      campaignId: SOURCE,
      sessionId: SESSION,
      participantId: FORMER_GM,
      revokedAt: AT,
    });
    bind(GM, 'gm');
    bind(PLAYER_1, 'player');
    bind(PLAYER_2, 'player');
    revokeCampaignSessionParticipant({
      campaignId: SOURCE,
      sessionId: SESSION,
      participantId: PLAYER_2,
      revokedAt: AT,
    });

    const grants = new SQLiteCampaignGrantStore(db);
    const issue = (participantId: string, expiresAt: string) =>
      grants.issueGrant({
        campaignId: SOURCE,
        participantId,
        issuerPublicKey: secrets.issuerPublicKey,
        scopes: ['campaign', 'gm'],
        issuedAt: AT,
        expiresAt,
      });
    const active = issue(PLAYER_1, LATER);
    const revoked = grants.revokeGrant(issue(PLAYER_2, LATER).grantId, AT);
    const expired = issue(PLAYER_3, '2026-12-15T00:00:00.000Z');
    db.prepare(
      `INSERT INTO campaign_participant_cursor (campaign_id, grant_id, participant_id,
         delivery_epoch_id, acked_sequence, updated_at) VALUES (?, ?, ?, 'epoch-1', 3, ?)`,
    ).run(SOURCE, active.grantId, PLAYER_1, AT);
    db.prepare(
      `INSERT INTO campaign_participant_cursor (campaign_id, grant_id, participant_id,
         delivery_epoch_id, acked_sequence, updated_at) VALUES (?, ?, ?, 'epoch-1', 1, ?)`,
    ).run(SOURCE, revoked.grantId, PLAYER_2, AT);

    const seatPublicKey = await seatCredentials(secrets);

    match = new DurableMatchStore({ path: matchPath, capabilityDb: () => db });
    await match.createMatch(sessionMeta());
    return {
      campaignPath,
      matchPath,
      hostInstanceId,
      grants: { active, revoked, expired },
      secrets,
      seatPublicKey,
    };
  } finally {
    match?.getDatabase().close();
    service.close();
    resetSQLiteService();
  }
}

/** Signs a token for a stored grant with the given issuer key pair. */
export function tokenFor(
  grant: ICampaignGrant,
  signer: { readonly publicKey: string; readonly privateKey: string },
) {
  return signCampaignGrantToken(grant, signer);
}
