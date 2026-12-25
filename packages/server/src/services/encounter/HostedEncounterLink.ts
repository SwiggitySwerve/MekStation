/**
 * Server-owned link from a repository encounter to the accepted hosted co-op
 * mission match that fights it. One immutable row per encounter and per match,
 * written in the same transaction that marks the encounter Launched. Rows are
 * never updated or deleted, so a match id can never be linked twice.
 * Completion lives in `hostedEncounterCompletion.ts`, which the match host
 * graph imports; keep this module's solo-battle imports out of that graph.
 */
import type Database from 'better-sqlite3';

import { createHash } from 'node:crypto';

import type { IMatchConfig } from '@/lib/multiplayer/server/IMatchStore';

import { coopMissionMatchConfig } from '@/lib/campaign/coop/coopMissionMatchConfig';
import { encounterTransitionError } from '@/services/encounter/EncounterLifecycle';
import { tableExists } from '@/services/persistence/sqliteSchema';
import { EncounterStatus, type IEncounter } from '@/types/encounter';
import { toCanonicalJson } from '@/utils/events/hashUtils';

import { hasSoloBattle } from '../campaignPersistence/SoloBattleStore';
import { writeEncounterStatus } from './encounterStatusWrite';
import { readHostedEncounterRow } from './hostedEncounterCompletion';
import { HOSTED_ENCOUNTER_LINKS_TABLE } from './hostedEncounterLinkTable';

export { completeHostedEncounter } from './hostedEncounterCompletion';

/** Everything the link binds. Values come from the verified durable match. */
export interface IHostedEncounterLinkIdentity {
  readonly encounterId: string;
  readonly matchId: string;
  readonly campaignId: string;
  readonly sessionId: string;
  readonly missionId: string;
  readonly contractId: string | null;
  readonly scenarioId: string | null;
  /** The stored match's own request fingerprint, never a client value. */
  readonly requestFingerprint: string;
}

export type HostedEncounterLinkRefusalCode =
  | 'HOSTED_LINK_ENCOUNTER_NOT_FOUND'
  | 'HOSTED_LINK_DUPLICATE'
  | 'HOSTED_LINK_CONFLICT'
  | 'HOSTED_LINK_ENCOUNTER_CHANGED'
  | 'HOSTED_LINK_MATCH_NOT_ACTIVE'
  | 'HOSTED_LINK_SOLO_OVERLAP'
  | 'HOSTED_LINK_CONFIG_MISMATCH'
  | 'HOSTED_LINK_INVALID_STATUS';

export type HostedEncounterLinkResult =
  | {
      readonly kind: 'created' | 'existing';
      readonly encounter: IEncounter;
    }
  | {
      readonly kind: 'refused';
      readonly status: 404 | 409;
      readonly code: HostedEncounterLinkRefusalCode;
      readonly error: string;
    };

interface ILinkRow {
  readonly encounter_id: string;
  readonly match_id: string;
  readonly digest: string;
}

function installHostedEncounterLinks(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS ${HOSTED_ENCOUNTER_LINKS_TABLE} (
    encounter_id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL UNIQUE,
    campaign_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    mission_id TEXT NOT NULL,
    contract_id TEXT,
    scenario_id TEXT,
    digest TEXT NOT NULL,
    linked_at TEXT NOT NULL
  )`);
}

/** True when the encounter, or the supplied match id, has an accepted hosted link. */
export function isHostedEncounterLink(
  db: Database.Database,
  encounterId: string,
  matchId?: string,
): boolean {
  return (
    tableExists(db, HOSTED_ENCOUNTER_LINKS_TABLE) &&
    !!db
      .prepare(
        `SELECT 1 FROM ${HOSTED_ENCOUNTER_LINKS_TABLE} WHERE encounter_id=? OR match_id=?`,
      )
      .get(encounterId, matchId ?? null)
  );
}

export function hostedEncounterLinkDigest(
  identity: IHostedEncounterLinkIdentity,
): string {
  return createHash('sha256').update(toCanonicalJson(identity)).digest('hex');
}

/** The stored match must have been created from this encounter's settings. */
function hostedEncounterConfigError(
  encounter: IEncounter,
  match: Pick<
    IMatchConfig,
    | 'mapRadius'
    | 'turnLimit'
    | 'optionalRules'
    | 'crippleThreshold'
    | 'forceRetreat'
    | 'customObjective'
    | 'mission'
    | 'environmentalConditions'
    | 'minefields'
  >,
): string | null {
  const local = coopMissionMatchConfig(encounter);
  return local.mapRadius === match.mapRadius &&
    local.turnLimit === match.turnLimit &&
    local.crippleThreshold === match.crippleThreshold &&
    local.forceRetreat === match.forceRetreat &&
    local.customObjective === match.customObjective &&
    toCanonicalJson(local.mission ?? null) ===
      toCanonicalJson(match.mission ?? null) &&
    toCanonicalJson(local.optionalRules) ===
      toCanonicalJson(match.optionalRules ?? []) &&
    toCanonicalJson(local.environmentalConditions ?? null) ===
      toCanonicalJson(match.environmentalConditions ?? null) &&
    toCanonicalJson(local.minefields ?? null) ===
      toCanonicalJson(match.minefields ?? null)
    ? null
    : 'Encounter settings do not match the hosted mission';
}

const refuse = (
  status: 404 | 409,
  code: HostedEncounterLinkRefusalCode,
  error: string,
): HostedEncounterLinkResult => ({ kind: 'refused', status, code, error });

/**
 * Link the encounter to the hosted match and mark it Launched, atomically.
 * An identical existing link is returned unchanged whatever the match's
 * status, so a retry of an accepted launch never fails or writes.
 */
export function linkHostedEncounter(
  db: Database.Database,
  identity: IHostedEncounterLinkIdentity,
  match: {
    readonly active: boolean;
    readonly config: Pick<
      IMatchConfig,
      | 'mapRadius'
      | 'turnLimit'
      | 'optionalRules'
      | 'crippleThreshold'
      | 'forceRetreat'
      | 'customObjective'
      | 'mission'
      | 'environmentalConditions'
      | 'minefields'
    >;
  },
): HostedEncounterLinkResult {
  const { encounterId, matchId } = identity;
  const digest = hostedEncounterLinkDigest(identity);
  return db
    .transaction((): HostedEncounterLinkResult => {
      const encounter = readHostedEncounterRow(db, encounterId);
      if (!encounter)
        return refuse(
          404,
          'HOSTED_LINK_ENCOUNTER_NOT_FOUND',
          'Encounter not found',
        );
      installHostedEncounterLinks(db);
      const rows = db
        .prepare(
          `SELECT encounter_id, match_id, digest FROM ${HOSTED_ENCOUNTER_LINKS_TABLE}
           WHERE encounter_id=? OR match_id=?`,
        )
        .all(encounterId, matchId) as ILinkRow[];
      const [row, ...others] = rows;
      if (row) {
        if (
          others.length > 0 ||
          row.encounter_id !== encounterId ||
          row.match_id !== matchId
        )
          return refuse(
            409,
            'HOSTED_LINK_DUPLICATE',
            'The encounter or the match is already linked',
          );
        if (row.digest !== digest)
          return refuse(
            409,
            'HOSTED_LINK_CONFLICT',
            'The accepted link names a different mission',
          );
        if (
          encounter.gameSessionId !== matchId ||
          (encounter.status !== EncounterStatus.Launched &&
            encounter.status !== EncounterStatus.Completed)
        )
          return refuse(
            409,
            'HOSTED_LINK_ENCOUNTER_CHANGED',
            'The linked encounter no longer names the hosted match',
          );
        return { kind: 'existing', encounter };
      }
      if (!match.active)
        return refuse(
          409,
          'HOSTED_LINK_MATCH_NOT_ACTIVE',
          'The hosted match is not active',
        );
      if (
        hasSoloBattle(db, encounterId, matchId) ||
        db
          .prepare(
            'SELECT 1 FROM encounters WHERE game_session_id = ? AND id <> ?',
          )
          .get(matchId, encounterId)
      )
        return refuse(
          409,
          'HOSTED_LINK_SOLO_OVERLAP',
          'The encounter or the match belongs to another battle',
        );
      const configError = hostedEncounterConfigError(encounter, match.config);
      if (configError)
        return refuse(409, 'HOSTED_LINK_CONFIG_MISMATCH', configError);
      const transition = encounterTransitionError(
        encounter,
        EncounterStatus.Launched,
        matchId,
      );
      if (transition)
        return refuse(409, 'HOSTED_LINK_INVALID_STATUS', transition);
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO ${HOSTED_ENCOUNTER_LINKS_TABLE}
         (encounter_id, match_id, campaign_id, session_id, mission_id, contract_id, scenario_id, digest, linked_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      ).run(
        encounterId,
        matchId,
        identity.campaignId,
        identity.sessionId,
        identity.missionId,
        identity.contractId,
        identity.scenarioId,
        digest,
        now,
      );
      writeEncounterStatus(
        db,
        encounterId,
        EncounterStatus.Launched,
        matchId,
        now,
      );
      const linked = readHostedEncounterRow(db, encounterId);
      if (!linked) throw new Error('Encounter not found');
      return { kind: 'created', encounter: linked };
    })
    .immediate();
}
