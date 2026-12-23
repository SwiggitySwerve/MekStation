/**
 * Disposable campaign and match stores for the link inventory tests.
 * `SQLiteService` runs the full migration ladder, the force and encounter
 * repositories create their tables, the solo stores, construction store
 * and assigned-construction resolver write their own rows, and
 * `DurableMatchStore` creates the hosted match. Tables those owners fill
 * only through gameplay are filled with plain rows that satisfy their
 * constraints. Everything lives in one temporary directory.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import Database from 'better-sqlite3';
import { copyFileSync } from 'node:fs';
import path from 'node:path';

import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { type IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import { storeCampaignRuleDecision } from '@/services/campaignPersistence/CampaignRuleMigrationStore';
import {
  ensureRuleReceipts,
  saveRuleReceipt,
} from '@/services/campaignPersistence/CampaignRuleReceipts';
import { ensureRuleReviews } from '@/services/campaignPersistence/CampaignRuleReviews';
import { writeCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { resolveAssignedConstruction } from '@/services/campaignPersistence/resolveAssignedConstruction';
import {
  bindSoloScenario,
  insertSoloBattle,
} from '@/services/campaignPersistence/SoloBattleStore';
import {
  authenticateSoloOwner,
  bindNewSoloOwner,
} from '@/services/campaignPersistence/SoloCampaignStore';
import { saveSoloSettlement } from '@/services/campaignPersistence/SoloSettlementStore';
import { insertSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { saveOpeningReceipt } from '@/services/encounter/EncounterOpeningReceipt';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { linkHostedEncounter } from '@/services/encounter/HostedEncounterLink';
import { getForceRepository } from '@/services/forces/ForceRepository';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

export const AT = '2026-12-14T00:00:00.000Z';
export const CAMPAIGN = 'camp-1';
export const DESIGN = 'custom-alpha';
export const SOLO_MATCH = 'match-solo-done';
export const HOSTED_MATCH = 'match-hosted';
export const SAVE_DIGEST = 'd'.repeat(64);
export const ORDINARY_MATCH = 'match-ordinary';
export const REQUEST_FINGERPRINT = 'f'.repeat(64);
/** Record bodies the report must never copy. */
export const SECRET_BODIES = [
  'OPENING-BODY-MARKER',
  'offer-secret-1',
  'binding-secret-1',
  'rules-fingerprint-1',
] as const;
const HOUSE_RULES = { ...DEFAULT_HOUSE_RULES_DRAFT, revision: 1 };

/**
 * The first event of an ordinary campaign launch, made by the session
 * producer with the campaign's recorded rules (producer 3). The marker sits
 * in a free-text field the recorded opening schema accepts.
 */
export function ordinaryOpening(matchId = ORDINARY_MATCH): IGameEvent {
  const session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 20,
      victoryConditions: [SECRET_BODIES[0]],
      optionalRules: [],
      encounterId: 'enc-ordinary',
      campaignId: CAMPAIGN,
      seed: 73,
      houseRules: reviewHouseRules(HOUSE_RULES).recorded,
    },
    [],
    { id: matchId, createdAt: AT },
  );
  return session.events[0];
}

function payload() {
  const unit = (unitId: string, version: number, pilotId: string) => ({
    unitId,
    unitRef: DESIGN,
    unitSource: 'custom',
    sourceVersion: version,
    unitName: `Alpha ${unitId}`,
    pilotId,
    chassisVariant: 'Alpha A',
    readiness: 'Ready',
  });
  return {
    schemaVersion: 2,
    campaignId: CAMPAIGN,
    savedAt: AT,
    originDeviceId: 'device-1',
    version: 3,
    instanceId: 'host-1',
    authority: { role: 'source' },
    body: {
      id: CAMPAIGN,
      name: 'Fixture',
      forces: [
        [
          'force-1',
          { id: 'force-1', name: 'Lance', unitIds: ['unit-a', 'unit-b'] },
        ],
      ],
      missions: [['mission-1', { id: 'mission-1', name: 'Raid' }]],
      unitCombatStates: { 'unit-a': { unitId: 'unit-a', armor: { CT: 3 } } },
      pendingBattleOutcomes: [{ matchId: HOSTED_MATCH }],
      processedBattleIds: [SOLO_MATCH],
      coopSession: { mode: 'host', matchId: HOSTED_MATCH },
      houseRules: HOUSE_RULES,
      rosterProjection: {
        campaignId: CAMPAIGN,
        units: [unit('unit-a', 1, 'pilot-ace'), unit('unit-b', 2, 'npc-2')],
        pilots: [{ pilotId: 'pilot-ace' }, { pilotId: 'npc-2' }],
        missions: [
          {
            id: 'rm-1',
            encounterId: 'enc-1',
            gameSessionId: SOLO_MATCH,
            campaignId: CAMPAIGN,
          },
        ],
        activeMissionId: null,
        missionCount: 1,
      },
    },
  };
}

function seedCampaign(db: Database.Database): void {
  const run = (sql: string, ...params: unknown[]) =>
    db.prepare(sql).run(...params);
  run(
    `INSERT INTO custom_units (id, chassis, variant, tonnage, tech_base, era, rules_level,
       data, current_version, created_at, updated_at)
     VALUES (?, 'Alpha', 'A', 20, 'Inner Sphere', 'Succession Wars', 'Standard', '{}', 2, ?, ?)`,
    DESIGN,
    AT,
    AT,
  );
  for (const version of [1, 2])
    run(
      'INSERT INTO unit_versions (id, unit_id, version, data, saved_at) VALUES (?, ?, ?, ?, ?)',
      `${DESIGN}-v${version}`,
      DESIGN,
      version,
      JSON.stringify({ tonnage: 20, armor: version }),
      AT,
    );
  run(
    `INSERT INTO pilots (id, name, created_at, updated_at) VALUES ('pilot-ace', 'Ace', ?, ?)`,
    AT,
    AT,
  );
  run(
    `INSERT INTO campaigns (id, version, schema_version, name, faction_id, campaign_date,
       balance, saved_at, origin_device_id, payload)
     VALUES (?, 3, 2, 'Fixture', 'mercenary', ?, 0, ?, 'device-1', ?)`,
    CAMPAIGN,
    AT,
    AT,
    JSON.stringify(payload()),
  );
  for (const [unitId, version] of [
    ['unit-a', 1],
    ['unit-b', 2],
  ] as const) {
    const data = resolveAssignedConstruction(db, {
      unitRef: DESIGN,
      unitSource: 'custom',
      sourceVersion: version,
    });
    if (!data) throw new Error('fixture design did not resolve');
    writeCampaignUnitConstruction(db, {
      campaignId: CAMPAIGN,
      unitId,
      unitRef: DESIGN,
      unitSource: 'custom',
      sourceVersion: version,
      data,
    });
  }
  // Two instances of one design version: separate damage, separate pilots.
  for (const [id, pilot, damage] of [
    ['inst-a', 'pinst-a', 'left arm gone'],
    ['inst-b', 'pinst-b', 'intact'],
  ]) {
    run(
      `INSERT INTO campaign_unit_instances (id, campaign_id, vault_unit_id, vault_unit_version,
         unit_name, unit_chassis, unit_variant, damage_state, created_at, updated_at)
       VALUES (?, ?, ?, 1, 'Alpha', 'Alpha', 'A', ?, ?, ?)`,
      id,
      CAMPAIGN,
      DESIGN,
      JSON.stringify({ note: damage }),
      AT,
      AT,
    );
  }
  run(
    `INSERT INTO campaign_pilot_instances (id, campaign_id, vault_pilot_id, pilot_name,
       assigned_unit_instance_id, created_at, updated_at)
     VALUES ('pinst-a', ?, 'pilot-ace', 'Ace', 'inst-a', ?, ?)`,
    CAMPAIGN,
    AT,
    AT,
  );
  run(
    `INSERT INTO campaign_pilot_instances (id, campaign_id, statblock_data, pilot_name,
       assigned_unit_instance_id, created_at, updated_at)
     VALUES ('pinst-b', ?, '{}', 'Npc', 'inst-b', ?, ?)`,
    CAMPAIGN,
    AT,
    AT,
  );
  run(
    "UPDATE campaign_unit_instances SET assigned_pilot_instance_id = 'pinst-a' WHERE id = 'inst-a'",
  );
  run(
    "UPDATE campaign_unit_instances SET assigned_pilot_instance_id = 'pinst-b' WHERE id = 'inst-b'",
  );
  run(
    `INSERT INTO encounters (id, name, status, map_config_json, victory_conditions_json,
       game_session_id, created_at, updated_at)
     VALUES ('enc-1', 'Raid', 'completed', '{}', '[]', ?, ?, ?)`,
    SOLO_MATCH,
    AT,
    AT,
  );
  run(
    "INSERT INTO campaign_session (campaign_id, session_id) VALUES (?, 'sess-1')",
    CAMPAIGN,
  );
  run(
    `INSERT INTO campaign_session_participant (campaign_id, session_id, participant_id, seat, bound_at)
     VALUES (?, 'sess-1', 'player-1', 'player', ?)`,
    CAMPAIGN,
    AT,
  );
  run(
    `INSERT INTO campaign_session_force_claim (campaign_id, session_id, mission_id, force_id,
       participant_id, claimed_at)
     VALUES (?, 'sess-1', 'mission-1', 'force-1', 'player-1', ?)`,
    CAMPAIGN,
    AT,
  );
  run(
    `INSERT INTO campaign_combat_outcome_inbox (outcome_id, outcome_version, campaign_id,
       command_id, command_digest, first_stream_revision, last_stream_revision,
       first_commit_position, last_commit_position, received_at)
     VALUES (?, 1, ?, 'cmd-1', ?, 1, 1, 1, 1, ?)`,
    HOSTED_MATCH,
    CAMPAIGN,
    'c'.repeat(64),
    AT,
  );
  db.transaction(() => {
    const access = bindNewSoloOwner(db, CAMPAIGN, 'host-1', 'snapshot');
    const { owner_id: ownerId } = authenticateSoloOwner(db, access);
    insertSoloWorkspace(db, CAMPAIGN, ownerId, 'e'.repeat(64));
    bindSoloScenario(db, 'enc-1', {
      campaignId: CAMPAIGN,
      contractId: 'mission-1',
      scenarioId: 'scn-1',
    });
    insertSoloBattle(db, {
      campaignId: CAMPAIGN,
      ownerId,
      launchId: 'launch-1',
      fingerprint: 'fp',
      encounterId: 'enc-1',
      matchId: SOLO_MATCH,
      save: {
        deployment: {},
        events: [{ gameId: SOLO_MATCH }],
        commands: [],
        digest: SAVE_DIGEST,
      } as never,
    });
    saveSoloSettlement(db, ownerId, SAVE_DIGEST, {
      campaignId: CAMPAIGN,
      matchId: SOLO_MATCH,
      appliedAt: AT,
      result: 'victory',
      payment: 0,
      salvageValue: 0,
      repairTickets: 0,
      pilotIds: ['pilot-ace'],
      unitIds: ['unit-a'],
    });
  })();
  seedPhase5(db, run);
}

/**
 * Phase 5 evidence: the staged rule decision, a rules receipt, a shared
 * review offer, an ordinary encounter's opening and a hosted encounter
 * link. Each owner creates its own table. The opening is written by its
 * receipt owner; the review is written only through gameplay, so it is a
 * plain row here.
 */
function seedPhase5(
  db: Database.Database,
  run: (sql: string, ...params: unknown[]) => Database.RunResult,
): void {
  db.transaction(() =>
    storeCampaignRuleDecision(db, {
      campaignId: CAMPAIGN,
      instanceId: 'host-1',
      sourceSha256: 'a'.repeat(64),
      fromSchema: 1,
      comparison: 'different',
      evidenceHash: null,
      resolved: 1,
    }),
  )();
  ensureRuleReceipts(db);
  saveRuleReceipt(db, SECRET_BODIES[3], {
    campaignId: CAMPAIGN,
    commandId: 'rules-1',
    head: { kind: 'snapshot', version: 2 },
    selection: HOUSE_RULES,
  });
  ensureRuleReviews(db);
  run(
    `INSERT INTO campaign_rule_reviews (campaign_id, session_id, participant_id, binding, offer_id, reviewed)
     VALUES (?, 'sess-1', 'player-1', ?, ?, 1)`,
    CAMPAIGN,
    SECRET_BODIES[2],
    SECRET_BODIES[1],
  );
  run(
    `INSERT INTO encounters (id, name, status, map_config_json, victory_conditions_json,
       game_session_id, created_at, updated_at)
     VALUES ('enc-ordinary', 'Ordinary', 'completed', '{}', '[]', ?, ?, ?)`,
    ORDINARY_MATCH,
    AT,
    AT,
  );
  db.transaction(() =>
    saveOpeningReceipt(db, {
      matchId: ORDINARY_MATCH,
      encounterId: 'enc-ordinary',
      campaignId: CAMPAIGN,
      first: ordinaryOpening(),
    }),
  )();
  run(
    `INSERT INTO encounters (id, name, status, map_config_json, victory_conditions_json,
       created_at, updated_at)
     VALUES ('enc-hosted', 'Hosted', 'ready', '{"radius":8}', '[]', ?, ?)`,
    AT,
    AT,
  );
  const linked = linkHostedEncounter(
    db,
    {
      encounterId: 'enc-hosted',
      matchId: HOSTED_MATCH,
      campaignId: CAMPAIGN,
      sessionId: 'sess-1',
      missionId: 'mission-1',
      contractId: null,
      scenarioId: null,
      requestFingerprint: REQUEST_FINGERPRINT,
    },
    { active: true, config: { mapRadius: 8, turnLimit: 20 } },
  );
  if (linked.kind !== 'created') throw new Error('fixture link was refused');
}

function hostedMeta(): IMatchMeta {
  return {
    matchId: HOSTED_MATCH,
    hostPlayerId: 'p1',
    playerIds: ['p1'],
    sideAssignments: [{ playerId: 'p1', side: 'player' }],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 8, turnLimit: 20 },
    coopMission: {
      campaignId: CAMPAIGN,
      sessionId: 'sess-1',
      missionId: 'mission-1',
      acceptedHead: { branchId: 'main', revision: 1, effectiveGeneration: 1 },
      requestFingerprint: REQUEST_FINGERPRINT,
    },
  } as IMatchMeta;
}

function phaseEvent(sequence: number): IGameEvent {
  return {
    id: `evt-${sequence}`,
    gameId: HOSTED_MATCH,
    sequence,
    timestamp: AT,
    type: GameEventType.PhaseChanged,
    turn: 1,
    phase: GamePhase.Initiative,
    payload: { fromPhase: GamePhase.Initiative, toPhase: GamePhase.Movement },
  } as IGameEvent;
}

export interface ILinkStorePaths {
  readonly campaignPath: string;
  readonly matchPath: string;
}

/** Builds both stores once, closes every handle and returns the files. */
export async function buildLinkStores(dir: string): Promise<ILinkStorePaths> {
  const campaignPath = path.join(dir, 'campaign.db');
  const matchPath = path.join(dir, 'matches.db');
  resetSQLiteService();
  const service = getSQLiteService({ path: campaignPath });
  service.initialize();
  getForceRepository().initialize();
  getEncounterRepository().initialize();
  const db = service.getDatabase();
  let match: DurableMatchStore | undefined;
  try {
    seedCampaign(db);
    match = new DurableMatchStore({ path: matchPath, capabilityDb: () => db });
    await match.createMatch(hostedMeta(), [phaseEvent(1)]);
    match
      .getDatabase()
      .prepare(
        `INSERT INTO mp_combat_outcome_outbox (match_id, outcome_id, outcome_version, outcome_json,
           created_at, published_at) VALUES (?, ?, 1, ?, ?, ?)`,
      )
      .run(
        HOSTED_MATCH,
        HOSTED_MATCH,
        JSON.stringify({ matchId: HOSTED_MATCH }),
        AT,
        AT,
      );
  } finally {
    match?.getDatabase().close();
    service.close();
    resetSQLiteService();
  }
  return { campaignPath, matchPath };
}

/**
 * A fresh writable copy of both files, changed by `mutate`, then reopened
 * read-only for the inventory.
 */
export function openCopies(
  paths: ILinkStorePaths,
  dir: string,
  mutate: { campaign?: string; matches?: string } = {},
): {
  campaign: Database.Database;
  matches: Database.Database;
  close: () => void;
} {
  const campaignCopy = path.join(dir, 'campaign-copy.db');
  const matchCopy = path.join(dir, 'matches-copy.db');
  copyFileSync(paths.campaignPath, campaignCopy);
  copyFileSync(paths.matchPath, matchCopy);
  for (const [file, sql] of [
    [campaignCopy, mutate.campaign],
    [matchCopy, mutate.matches],
  ] as const) {
    if (!sql) continue;
    const writable = new Database(file);
    writable.exec(sql);
    writable.close();
  }
  const campaign = new Database(campaignCopy, {
    readonly: true,
    fileMustExist: true,
  });
  const matches = new Database(matchCopy, {
    readonly: true,
    fileMustExist: true,
  });
  return {
    campaign,
    matches,
    close: () => {
      campaign.close();
      matches.close();
    },
  };
}
