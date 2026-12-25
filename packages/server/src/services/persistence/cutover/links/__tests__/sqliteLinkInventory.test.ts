/**
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { hashState } from '@/utils/events/hashUtils';

import { openStoreCopies } from '../../__tests__/storeCopies';
import { inventorySqliteDatabase } from '../../sqlite';
import { encodeSqliteTuple } from '../../sqlite/sqliteCanonical';
import { inventorySqliteLinks } from '../inventorySqliteLinks';
import { readOnlyStatement } from '../sqliteLinkReader';
import {
  ConstructionLibraryState,
  EncounterLinkState,
  type ISqliteLinkInventory,
  SqliteLinkFindingCode,
  SqliteLinkKind,
  SqliteLinkSeverity,
  SqliteLinkStatus,
  SqliteLinkStore,
} from '../sqliteLinkTypes';
import {
  buildLinkStores,
  CAMPAIGN,
  DESIGN,
  HOSTED_MATCH,
  type ILinkStorePaths,
  ORDINARY_MATCH,
  SAVE_DIGEST,
  SECRET_BODIES,
  SOLO_MATCH,
} from './linkStores';

let root: string;
let paths: ILinkStorePaths;
let caseIndex = 0;

beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'sql-links-'));
  paths = await buildLinkStores(root);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function inventoryOf(mutate: { campaign?: string; matches?: string } = {}) {
  const dir = mkdtempSync(path.join(root, `case-${(caseIndex += 1)}-`));
  const copies = openStoreCopies(paths, dir, mutate);
  try {
    return inventorySqliteLinks({
      campaign: copies.campaign,
      matches: copies.matches,
    });
  } finally {
    copies.close();
  }
}

const codes = (inventory: ISqliteLinkInventory) =>
  inventory.findings.map((finding) => `${finding.code} ${finding.detail}`);

const linksOf = (inventory: ISqliteLinkInventory, kind: SqliteLinkKind) =>
  inventory.links.filter((link) => link.kind === kind);

const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');

/** The ordinary opening exactly as the receipt owner stored it. */
function storedOpening(): string {
  const db = new Database(paths.campaignPath, {
    readonly: true,
    fileMustExist: true,
  });
  try {
    const row = db
      .prepare(
        'SELECT opening FROM encounter_battle_openings WHERE match_id = ?',
      )
      .get(ORDINARY_MATCH) as { opening: string };
    return row.opening;
  } finally {
    db.close();
  }
}

const sqlText = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** The parts of a stored opening the forgeries below rewrite. */
interface IForgeableOpening {
  gameId: string;
  payload: {
    replayFidelityVersion?: number;
    config: {
      campaignId?: string;
      houseRules?: { values: unknown };
    };
  };
}

/**
 * Rewrite the stored opening and store its matching digest, so only the
 * battle opening owner's read can tell the forgery apart.
 */
function resignedOpening(
  edit: (opening: IForgeableOpening) => void,
  matchId = ORDINARY_MATCH,
): string {
  const opening = JSON.parse(storedOpening()) as IForgeableOpening;
  edit(opening);
  return `UPDATE encounter_battle_openings
    SET match_id = ${sqlText(matchId)}, opening = ${sqlText(JSON.stringify(opening))},
      digest = ${sqlText(hashState(opening))}
    WHERE match_id = ${sqlText(ORDINARY_MATCH)}`;
}

describe('inventorySqliteLinks on a consistent pair of stores', () => {
  let inventory: ISqliteLinkInventory;
  beforeAll(() => {
    inventory = inventoryOf();
  });

  it('reports no findings and resolves every required link', () => {
    expect(codes(inventory)).toEqual([]);
    expect(inventory.counts.links[SqliteLinkStatus.Dangling]).toBe(0);
    expect(inventory.counts.links[SqliteLinkStatus.Ambiguous]).toBe(0);
    expect(inventory.counts.links[SqliteLinkStatus.Unchecked]).toBe(0);
    const byKind: Record<string, string[]> = {};
    for (const link of inventory.links)
      (byKind[link.kind] ??= []).push(`${link.targetId}:${link.status}`);
    expect(byKind).toEqual({
      [SqliteLinkKind.CampaignBattleToMatch]: [
        `${HOSTED_MATCH}:resolved`,
        `${HOSTED_MATCH}:resolved`,
        `${SOLO_MATCH}:resolved`,
        `${SOLO_MATCH}:resolved`,
      ],
      [SqliteLinkKind.CombatStateToRosterUnit]: ['unit-a:resolved'],
      [SqliteLinkKind.ConstructionToDesignVersion]: [
        `${DESIGN}@1:resolved`,
        `${DESIGN}@2:resolved`,
      ],
      [SqliteLinkKind.EncounterSourceToMission]: ['mission-1:resolved'],
      [SqliteLinkKind.EncounterToMatch]: [
        `${SOLO_MATCH}:resolved`,
        `${HOSTED_MATCH}:resolved`,
        `${ORDINARY_MATCH}:resolved`,
      ],
      [SqliteLinkKind.ForceClaimToForce]: ['force-1:resolved'],
      [SqliteLinkKind.ForceClaimToMission]: ['mission-1:resolved'],
      [SqliteLinkKind.ForceToRosterUnit]: [
        'unit-a:resolved',
        'unit-b:resolved',
      ],
      [SqliteLinkKind.HostedLinkToCampaignSession]: ['sess-1:resolved'],
      [SqliteLinkKind.HostedLinkToEncounter]: ['enc-hosted:resolved'],
      [SqliteLinkKind.HostedLinkToMatch]: [`${HOSTED_MATCH}:resolved`],
      [SqliteLinkKind.HostedLinkToMission]: ['mission-1:resolved'],
      [SqliteLinkKind.InboxToOutbox]: [`${HOSTED_MATCH}:resolved`],
      [SqliteLinkKind.InstanceToDesignVersion]: [
        `${DESIGN}@1:resolved`,
        `${DESIGN}@1:resolved`,
      ],
      [SqliteLinkKind.InstanceToPilotInstance]: [
        'pinst-a:resolved',
        'pinst-b:resolved',
      ],
      [SqliteLinkKind.MatchToCampaign]: [`${CAMPAIGN}:resolved`],
      [SqliteLinkKind.MatchToCampaignSession]: ['sess-1:resolved'],
      [SqliteLinkKind.MatchToMission]: ['mission-1:resolved'],
      [SqliteLinkKind.OpeningToEncounter]: ['enc-ordinary:resolved'],
      [SqliteLinkKind.PilotInstanceToVaultPilot]: ['pilot-ace:resolved'],
      [SqliteLinkKind.ReceiptToSoloBattle]: [`${SOLO_MATCH}:resolved`],
      [SqliteLinkKind.RosterMissionToEncounter]: ['enc-1:resolved'],
      // A roster-local NPC id has no vault pilot; that is allowed.
      [SqliteLinkKind.RosterPilotToVaultPilot]: [
        'npc-2:absent',
        'pilot-ace:resolved',
      ],
      [SqliteLinkKind.RosterUnitToConstruction]: [
        'unit-a:resolved',
        'unit-b:resolved',
      ],
      [SqliteLinkKind.RosterUnitToDesign]: [
        `${DESIGN}:resolved`,
        `${DESIGN}:resolved`,
      ],
      [SqliteLinkKind.RosterUnitToPilot]: [
        'pilot-ace:resolved',
        'npc-2:resolved',
      ],
      [SqliteLinkKind.RowToCampaign]: Array(20).fill(`${CAMPAIGN}:resolved`),
      [SqliteLinkKind.RuleReviewToParticipant]: ['player-1:resolved'],
      [SqliteLinkKind.SessionToCampaignSession]: [
        'sess-1:resolved',
        'sess-1:resolved',
      ],
      [SqliteLinkKind.SoloBattleToEncounter]: ['enc-1:resolved'],
    });
    expect(inventory.absentTables).toEqual([]);
  });

  it('keeps every saved design version apart from each enrolled frozen copy', () => {
    const design = inventory.designs.find(
      (entry) => entry.designId === DESIGN,
    )!;
    expect(design.currentVersion).toBe(2);
    expect(design.versions.map((version) => version.version)).toEqual([1, 2]);
    expect(
      new Set(design.versions.map((version) => version.dataSha256)).size,
    ).toBe(2);
    const copies = inventory.constructions.map((copy) => ({
      unitId: copy.unitId,
      version: copy.sourceVersion,
      verified: copy.verified,
      library: copy.library,
    }));
    expect(copies).toEqual([
      {
        unitId: 'unit-a',
        version: 1,
        verified: true,
        library: ConstructionLibraryState.SameBytes,
      },
      {
        unitId: 'unit-b',
        version: 2,
        verified: true,
        library: ConstructionLibraryState.SameBytes,
      },
    ]);
    expect(inventory.constructions[0].dataSha256).not.toBe(
      inventory.constructions[1].dataSha256,
    );
  });

  it('keeps two instances of one design version with separate damage and pilots', () => {
    const [a, b] = inventory.unitInstances;
    expect([a.designId, a.designVersion, b.designId, b.designVersion]).toEqual([
      DESIGN,
      1,
      DESIGN,
      1,
    ]);
    expect(a.damageStateSha256).not.toBe(b.damageStateSha256);
    expect([a.assignedPilotInstanceId, b.assignedPilotInstanceId]).toEqual([
      'pinst-a',
      'pinst-b',
    ]);
    expect(
      inventory.pilotInstances.map((pilot) => pilot.assignedUnitInstanceId),
    ).toEqual(['inst-a', 'inst-b']);
  });

  it('joins processed, pending, solo, settled and hosted battles across both stores', () => {
    const solo = inventory.battles.find(
      (battle) => battle.matchId === SOLO_MATCH,
    )!;
    expect(solo.soloBattle).toMatchObject({
      campaignId: CAMPAIGN,
      encounterId: 'enc-1',
      saveDigest: SAVE_DIGEST,
    });
    expect(solo.receipt).not.toBeNull();
    expect(solo.processedIn).toEqual([CAMPAIGN]);
    expect(solo.encounterIds).toEqual(['enc-1']);
    const hosted = inventory.battles.find(
      (battle) => battle.matchId === HOSTED_MATCH,
    )!;
    expect(hosted.hostedCampaignId).toBe(CAMPAIGN);
    expect(hosted.hostedSessionId).toBe('sess-1');
    expect(hosted.pendingIn).toEqual([CAMPAIGN]);
    expect(hosted.outbox).toMatchObject({
      outcomeId: HOSTED_MATCH,
      outcomeVersion: 1,
      published: true,
    });
    expect(hosted.inbox).toHaveLength(1);
    expect(hosted.campaignIds).toEqual([CAMPAIGN]);
    expect(hosted.hostedEncounterLink).toMatchObject({
      encounterId: 'enc-hosted',
      campaignId: CAMPAIGN,
      sessionId: 'sess-1',
      missionId: 'mission-1',
      digestVerified: true,
      encounterState: EncounterLinkState.Current,
    });
    expect(hosted.encounterOpening).toBeNull();
    const ordinary = inventory.battles.find(
      (battle) => battle.matchId === ORDINARY_MATCH,
    )!;
    expect(ordinary.encounterOpening).toMatchObject({
      encounterId: 'enc-ordinary',
      campaignId: CAMPAIGN,
      digestVerified: true,
      openingDigest: hashState(JSON.parse(storedOpening())),
      encounterState: EncounterLinkState.Current,
      encounterCompleted: true,
    });
    expect(ordinary.encounterOpening?.openingDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(ordinary.hostedEncounterLink).toBeNull();
    expect(ordinary.campaignIds).toEqual([CAMPAIGN]);
    expect(ordinary.encounterIds).toEqual(['enc-ordinary']);
    const inbox = linksOf(inventory, SqliteLinkKind.InboxToOutbox);
    expect(inbox).toHaveLength(1);
    expect(inbox[0].targets[0].store).toBe(SqliteLinkStore.Matches);
    for (const kind of [
      SqliteLinkKind.MatchToCampaign,
      SqliteLinkKind.MatchToCampaignSession,
      SqliteLinkKind.MatchToMission,
    ])
      expect(linksOf(inventory, kind).map((link) => link.status)).toEqual([
        SqliteLinkStatus.Resolved,
      ]);
  });

  it('addresses rows exactly as the raw copy inventory does', () => {
    const dir = mkdtempSync(path.join(root, 'raw-'));
    const copies = openStoreCopies(paths, dir);
    try {
      const raw = {
        [SqliteLinkStore.Campaign]: inventorySqliteDatabase(copies.campaign),
        [SqliteLinkStore.Matches]: inventorySqliteDatabase(copies.matches),
      };
      expect(inventory.tables.length).toBeGreaterThan(15);
      for (const digest of inventory.tables) {
        const table = raw[digest.store].inventory.tables.find(
          (entry) => entry.name === digest.table,
        )!;
        expect([digest.table, digest.rowCount, digest.contentHash]).toEqual([
          table.name,
          table.rowCount,
          table.contentHash,
        ]);
      }
      const refs = inventory.links.flatMap((link) => [
        link.from,
        ...link.targets,
      ]);
      expect(refs.length).toBeGreaterThan(40);
      for (const ref of refs)
        expect(raw[ref.store].keys[ref.table]).toContain(ref.key);
      expect(inventory.campaigns[0].ref.key).toBe(
        encodeSqliteTuple([CAMPAIGN]),
      );
      expect(inventory.campaigns[0].payloadSha256).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      copies.close();
    }
  });

  it('copies no record body into the report', () => {
    const report = JSON.stringify(inventory);
    for (const body of [
      'left arm gone',
      '"armor"',
      'Fixture',
      'credential',
      '"fp"',
      'Raid',
      ...SECRET_BODIES,
    ])
      expect(report).not.toContain(body);
  });

  it('is deterministic across fresh copies', () => {
    expect(inventoryOf().inventoryHash).toBe(inventory.inventoryHash);
  });
});

describe('inventorySqliteLinks flags each defect explicitly', () => {
  it('a library revision that no longer rebuilds its frozen copy', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE unit_versions SET data = '{"tonnage":25}' WHERE unit_id = '${DESIGN}' AND version = 1`,
    });
    expect(inventory.constructions.map((copy) => copy.library)).toEqual([
      ConstructionLibraryState.Differs,
      ConstructionLibraryState.SameBytes,
    ]);
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.ConstructionDiffersFromLibrary} campaign ${CAMPAIGN} unit unit-a`,
      ),
    ]);
  });

  it('a pruned library revision is absent, not a conflict', () => {
    const inventory = inventoryOf({
      campaign: `DELETE FROM unit_versions WHERE unit_id = '${DESIGN}' AND version = 1`,
    });
    expect(inventory.constructions[0].library).toBe(
      ConstructionLibraryState.RevisionAbsent,
    );
    expect(codes(inventory)).toEqual([]);
    expect(
      linksOf(inventory, SqliteLinkKind.ConstructionToDesignVersion)[0].status,
    ).toBe(SqliteLinkStatus.Absent);
  });

  it('a frozen copy the construction owner rejects', () => {
    const inventory = inventoryOf({
      // Simulates storage damage: the owner's write-once trigger is bypassed.
      campaign: `DROP TRIGGER campaign_unit_construction_no_update;
        UPDATE campaign_unit_construction SET data = '{"id":"other"}' WHERE unit_id = 'unit-b'`,
    });
    expect(inventory.constructions[1].verified).toBe(false);
    expect(codes(inventory)).toContainEqual(
      expect.stringContaining(
        `${SqliteLinkFindingCode.ConstructionUnverified} campaign ${CAMPAIGN} unit unit-b`,
      ),
    );
  });

  describe('a roster unit a solo battle deployed keeps its frozen construction', () => {
    // Solo launch admits only a bound copy and records the roster unit in
    // the battle's launch manifest; the fixture battle has no manifest.
    const deployed = (unitId: string) => `UPDATE solo_battles
      SET save = json_set(save, '$.deployment.unitManifest', json_object(
        'player-1-ally', json_object('notOnRoster', json('true')),
        'player-2-${DESIGN}', json_object('rosterUnitId', '${unitId}')))
      WHERE match_id = '${SOLO_MATCH}';`;
    const loseCopy = `DELETE FROM campaign_unit_construction WHERE unit_id = 'unit-a';
      DELETE FROM campaign_unit_assignment WHERE unit_id = 'unit-a';`;
    const constructionLinks = (inventory: ISqliteLinkInventory) =>
      linksOf(inventory, SqliteLinkKind.RosterUnitToConstruction).map(
        (link) => `${link.targetId}:${link.status}:${link.required}`,
      );

    it('a deployed unit whose copy and assignment are gone is dangling', () => {
      const inventory = inventoryOf({
        campaign: deployed('unit-a') + loseCopy,
      });
      expect(constructionLinks(inventory)).toEqual([
        'unit-a:dangling:true',
        'unit-b:resolved:false',
      ]);
      expect(codes(inventory)).toEqual([
        expect.stringContaining(
          `${SqliteLinkFindingCode.DanglingReference} ${SqliteLinkKind.RosterUnitToConstruction}: payload.body.rosterProjection.units[unit-a].unitId names unit-a`,
        ),
      ]);
    });

    it('a deployed unit with its copy resolves its required link', () => {
      const inventory = inventoryOf({ campaign: deployed('unit-a') });
      expect(constructionLinks(inventory)).toEqual([
        'unit-a:resolved:true',
        'unit-b:resolved:false',
      ]);
      expect(codes(inventory)).toEqual([]);
    });

    it('a lost copy without deployment evidence stays absent for review', () => {
      // A legacy or adopted assignment may never have had a copy here.
      const inventory = inventoryOf({ campaign: loseCopy });
      expect(constructionLinks(inventory)).toEqual([
        'unit-a:absent:false',
        'unit-b:resolved:false',
      ]);
      expect(codes(inventory)).toEqual([]);
    });

    it('another campaign deploying the same unit id binds nothing here', () => {
      const inventory = inventoryOf({
        campaign: `${deployed('unit-a')}${loseCopy}
          UPDATE solo_battles SET campaign_id = 'camp-other' WHERE match_id = '${SOLO_MATCH}';`,
      });
      expect(constructionLinks(inventory)).toEqual([
        'unit-a:absent:false',
        'unit-b:resolved:false',
      ]);
      expect(codes(inventory)).not.toContainEqual(
        expect.stringContaining(SqliteLinkKind.RosterUnitToConstruction),
      );
    });
  });

  it('a design whose current version has no saved row', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE custom_units SET current_version = 3`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(SqliteLinkFindingCode.DesignVersionGap),
    ]);
  });

  it('one pilot instance assigned to two unit instances', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE campaign_unit_instances SET assigned_pilot_instance_id = 'pinst-a' WHERE id = 'inst-b'`,
    });
    expect(codes(inventory)).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          `${SqliteLinkFindingCode.PilotAssignedTwice} pilot instance pinst-a`,
        ),
        expect.stringContaining(
          `${SqliteLinkFindingCode.AssignmentNotReciprocal} unit instance inst-b`,
        ),
        expect.stringContaining(
          `${SqliteLinkFindingCode.AssignmentNotReciprocal} pilot instance pinst-b`,
        ),
      ]),
    );
  });

  it('a battle both pending and processed', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE campaigns SET payload = json_set(payload, '$.body.processedBattleIds', json_array('${SOLO_MATCH}', '${HOSTED_MATCH}'))`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.OutcomePendingAndProcessed} campaign ${CAMPAIGN}: battle ${HOSTED_MATCH}`,
      ),
    ]);
  });

  it('a settlement receipt for a battle the campaign has not applied', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE campaigns SET payload = json_set(payload, '$.body.processedBattleIds', json_array())`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.ReceiptDisagreesWithCampaign} solo battle ${SOLO_MATCH}`,
      ),
    ]);
  });

  it('a receipt issued for another battle digest', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE solo_battle_receipts SET battle_digest = '${'0'.repeat(64)}'`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(SqliteLinkFindingCode.ReceiptDigestMismatch),
    ]);
  });

  it('session rows and a hosted match whose campaign session is gone', () => {
    const inventory = inventoryOf({ campaign: 'DELETE FROM campaign_session' });
    expect(
      linksOf(inventory, SqliteLinkKind.SessionToCampaignSession).map(
        (link) => link.status,
      ),
    ).toEqual([SqliteLinkStatus.Dangling, SqliteLinkStatus.Dangling]);
    expect(
      linksOf(inventory, SqliteLinkKind.MatchToCampaignSession)[0].status,
    ).toBe(SqliteLinkStatus.Dangling);
    expect(
      linksOf(inventory, SqliteLinkKind.HostedLinkToCampaignSession)[0].status,
    ).toBe(SqliteLinkStatus.Dangling);
    expect(
      codes(inventory).every((code) =>
        code.startsWith(SqliteLinkFindingCode.DanglingReference),
      ),
    ).toBe(true);
    expect(codes(inventory)).toHaveLength(4);
  });

  it('resolves a hosted encounter, mission and seats through the same registered session before its first revision', () => {
    const inventory = inventoryOf({
      campaign: 'DELETE FROM campaign_session',
      matches: `INSERT INTO mp_matches (match_id, status, created_at, updated_at, meta_json)
        SELECT 'sess-1', 'lobby', created_at, updated_at,
          json_set(json_remove(meta_json, '$.coopMission'), '$.matchId', 'sess-1',
            '$.coopCampaign', json_object('campaignId', '${CAMPAIGN}'))
        FROM mp_matches WHERE match_id = '${HOSTED_MATCH}'`,
    });
    expect(codes(inventory)).toEqual([]);
    for (const kind of [
      SqliteLinkKind.HostedLinkToCampaignSession,
      SqliteLinkKind.MatchToCampaignSession,
      SqliteLinkKind.SessionToCampaignSession,
    ]) {
      const links = linksOf(inventory, kind);
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        expect(link.status).toBe(SqliteLinkStatus.Resolved);
        expect(link.targets.map((row) => row.table)).toEqual(['mp_matches']);
      }
    }
  });

  it('keeps both campaign references when hosted mission and registration disagree', () => {
    const inventory = inventoryOf({
      matches: `UPDATE mp_matches SET meta_json = json_set(
        meta_json, '$.coopCampaign.campaignId', 'other-campaign')`,
    });
    const battle = inventory.battles.find((b) => b.matchId === HOSTED_MATCH);
    expect(battle?.hostedCampaignId).toBe(CAMPAIGN);
    expect(battle?.campaignIds).toEqual([CAMPAIGN, 'other-campaign']);
    expect(linksOf(inventory, SqliteLinkKind.MatchToCampaign)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          targetId: CAMPAIGN,
          status: SqliteLinkStatus.Resolved,
        }),
        expect.objectContaining({
          targetId: 'other-campaign',
          status: SqliteLinkStatus.Dangling,
        }),
      ]),
    );
    expect(inventory.findings.map(({ code }) => code)).toContain(
      SqliteLinkFindingCode.BattleClaimedByCampaigns,
    );
  });

  it('keeps a conflicting campaign ID in the registered campaign state', () => {
    const inventory = inventoryOf({
      matches: `UPDATE mp_matches SET meta_json = json_set(
        meta_json, '$.coopCampaign.campaignId', '${CAMPAIGN}',
        '$.coopCampaign.state.campaignId', 'lost-state')`,
    });
    expect(linksOf(inventory, SqliteLinkKind.MatchToCampaign)).toContainEqual(
      expect.objectContaining({
        targetId: 'lost-state',
        status: SqliteLinkStatus.Dangling,
      }),
    );
    expect(inventory.findings.map(({ code }) => code)).toContain(
      SqliteLinkFindingCode.BattleClaimedByCampaigns,
    );
  });

  it('checks a repeated hosted campaign ID once and preserves the mission link', () => {
    const inventory = inventoryOf({
      matches: `UPDATE mp_matches SET meta_json = json_set(
        meta_json, '$.coopCampaign.campaignId', '${CAMPAIGN}')`,
    });
    expect(inventory.findings).toEqual([]);
    expect(linksOf(inventory, SqliteLinkKind.MatchToCampaign)).toHaveLength(1);
    expect(linksOf(inventory, SqliteLinkKind.MatchToMission)).toHaveLength(1);
  });

  it('a battle claimed by two campaigns', () => {
    const inventory = inventoryOf({
      campaign: `INSERT INTO campaigns SELECT 'camp-2', version, schema_version, name, faction_id,
        campaign_date, balance, saved_at, origin_device_id,
        json_set(payload, '$.campaignId', 'camp-2', '$.body.id', 'camp-2',
          '$.body.rosterProjection.campaignId', 'camp-2', '$.body.coopSession', json('null'))
        FROM campaigns WHERE id = '${CAMPAIGN}'`,
    });
    expect(codes(inventory)).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          `${SqliteLinkFindingCode.BattleClaimedByCampaigns} battle ${SOLO_MATCH} is claimed by campaigns ${CAMPAIGN}, camp-2`,
        ),
        expect.stringContaining(
          `${SqliteLinkFindingCode.BattleClaimedByCampaigns} battle ${HOSTED_MATCH}`,
        ),
      ]),
    );
  });

  it('a force row whose roster unit two campaigns hold', () => {
    const inventory = inventoryOf({
      campaign: `INSERT INTO campaigns SELECT 'camp-2', version, schema_version, name, faction_id,
        campaign_date, balance, saved_at, origin_device_id,
        json_set(payload, '$.campaignId', 'camp-2', '$.body.id', 'camp-2',
          '$.body.rosterProjection.campaignId', 'camp-2', '$.body.coopSession', json('null'),
          '$.body.processedBattleIds', json_array(), '$.body.pendingBattleOutcomes', json_array())
        FROM campaigns WHERE id = '${CAMPAIGN}';
      INSERT INTO forces (id, name, created_at, updated_at) VALUES ('force-row', 'Lance', 't', 't');
      INSERT INTO force_assignments (id, force_id, slot, roster_unit_id)
        VALUES ('fa-1', 'force-row', 0, 'unit-a');`,
    });
    const [link] = linksOf(
      inventory,
      SqliteLinkKind.ForceAssignmentToRosterUnit,
    );
    expect(link.status).toBe(SqliteLinkStatus.Ambiguous);
    expect(link.targets.map((target) => target.key)).toEqual([
      encodeSqliteTuple([CAMPAIGN]),
      encodeSqliteTuple(['camp-2']),
    ]);
    expect(codes(inventory)).toContainEqual(
      expect.stringContaining(
        `${SqliteLinkFindingCode.AmbiguousReference} ${SqliteLinkKind.ForceAssignmentToRosterUnit}: roster_unit_id names unit-a, which 2 records hold`,
      ),
    );
  });

  it('an accepted outcome version the match did not record', () => {
    const inventory = inventoryOf({
      matches: 'UPDATE mp_combat_outcome_outbox SET outcome_version = 2',
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.OutcomeVersionConflict} outcome ${HOSTED_MATCH}`,
      ),
    ]);
  });

  it('an unsupported campaign schema and an unreadable hosted match', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE campaigns SET payload = json_set(payload, '$.schemaVersion', 99)`,
      matches: `UPDATE mp_matches SET meta_json = 'not json'`,
    });
    expect(codes(inventory)).toEqual(
      expect.arrayContaining([
        expect.stringContaining(SqliteLinkFindingCode.UnsupportedSchemaVersion),
        expect.stringContaining(
          `${SqliteLinkFindingCode.UnparseableRecord} hosted match ${HOSTED_MATCH}`,
        ),
      ]),
    );
  });
});

describe('inventorySqliteLinks checks Phase 5 encounter evidence', () => {
  const battleOf = (inventory: ISqliteLinkInventory, matchId: string) =>
    inventory.battles.find((battle) => battle.matchId === matchId)!;

  it('an opening whose stored digest no longer covers the opening', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE encounter_battle_openings SET digest = '${'0'.repeat(64)}'`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.LinkDigestMismatch} opening ${ORDINARY_MATCH}`,
      ),
    ]);
    expect(battleOf(inventory, ORDINARY_MATCH).encounterOpening).toMatchObject({
      digestVerified: false,
      openingDigest: null,
    });
  });

  it('a re-signed opening whose recorded rules the opening owner refuses', () => {
    const inventory = inventoryOf({
      campaign: resignedOpening((opening) => {
        opening.payload.config.houseRules = {
          ...opening.payload.config.houseRules,
          values: { rangedPenaltyPerWound: 'x' },
        };
      }),
    });
    expect(codes(inventory)).toEqual([
      `${SqliteLinkFindingCode.RuleRecordInconsistent} opening ${ORDINARY_MATCH}: the battle opening owner refuses its recorded rules`,
    ]);
    expect(inventory.findings[0].severity).toBe(SqliteLinkSeverity.Conflict);
    expect(battleOf(inventory, ORDINARY_MATCH).encounterOpening).toMatchObject({
      digestVerified: true,
      openingDigest: null,
    });
    expect(JSON.stringify(inventory)).not.toContain(SECRET_BODIES[0]);
  });

  it('a re-signed opening that records no campaign rules', () => {
    const inventory = inventoryOf({
      campaign: resignedOpening((opening) => {
        delete opening.payload.replayFidelityVersion;
        delete opening.payload.config.houseRules;
      }),
    });
    expect(codes(inventory)).toEqual([
      `${SqliteLinkFindingCode.RuleRecordInconsistent} opening ${ORDINARY_MATCH}: the battle opening owner refuses its recorded rules`,
    ]);
    expect(
      battleOf(inventory, ORDINARY_MATCH).encounterOpening?.openingDigest,
    ).toBeNull();
  });

  it('a re-signed opening bound to another campaign', () => {
    const inventory = inventoryOf({
      campaign: resignedOpening((opening) => {
        opening.payload.config.campaignId = 'camp-other';
      }),
    });
    expect(codes(inventory)).toEqual([
      `${SqliteLinkFindingCode.IdentityMismatch} opening ${ORDINARY_MATCH}: the opening event names another match, encounter or campaign`,
    ]);
    expect(battleOf(inventory, ORDINARY_MATCH).encounterOpening).toMatchObject({
      digestVerified: true,
      openingDigest: null,
    });
  });

  it('a re-signed opening the ordinary launch owner would never admit', () => {
    const devMatch = 'dev-campaign-v3-forged';
    const inventory = inventoryOf({
      campaign: resignedOpening((opening) => {
        opening.gameId = devMatch;
      }, devMatch),
    });
    expect(codes(inventory)).toEqual([
      `${SqliteLinkFindingCode.IdentityMismatch} opening ${devMatch}: the opening is not an ordinary launch of its campaign`,
    ]);
    expect(battleOf(inventory, devMatch).encounterOpening).toMatchObject({
      digestVerified: true,
      openingDigest: null,
      encounterState: EncounterLinkState.Superseded,
    });
  });

  it('an opening event that names another encounter', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE encounter_battle_openings
        SET opening = json_set(opening, '$.payload.config.encounterId', 'enc-other')`,
    });
    expect(codes(inventory)).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          `${SqliteLinkFindingCode.IdentityMismatch} opening ${ORDINARY_MATCH}: the opening event names another`,
        ),
        expect.stringContaining(SqliteLinkFindingCode.LinkDigestMismatch),
      ]),
    );
  });

  it('an unreadable opening', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE encounter_battle_openings SET opening = 'not json'`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.UnparseableRecord} opening ${ORDINARY_MATCH}`,
      ),
    ]);
  });

  it('a superseded ordinary launch keeps its opening without a blocker', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE encounters SET status = 'launched', game_session_id = 'match-relaunch'
        WHERE id = 'enc-ordinary'`,
    });
    expect(codes(inventory)).toEqual([]);
    expect(
      battleOf(inventory, ORDINARY_MATCH).encounterOpening?.encounterState,
    ).toBe(EncounterLinkState.Superseded);
  });

  it('an opening whose completed encounter was deleted is absent, not dangling', () => {
    const inventory = inventoryOf({
      campaign: `DELETE FROM encounters WHERE id = 'enc-ordinary'`,
    });
    expect(codes(inventory)).toEqual([]);
    expect(
      linksOf(inventory, SqliteLinkKind.OpeningToEncounter)[0].status,
    ).toBe(SqliteLinkStatus.Absent);
    expect(
      battleOf(inventory, ORDINARY_MATCH).encounterOpening?.encounterState,
    ).toBe(EncounterLinkState.EncounterAbsent);
  });

  it('an encounter that names its opening match but is not launched', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE encounters SET status = 'ready' WHERE id = 'enc-ordinary'`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.IdentityMismatch} opening ${ORDINARY_MATCH}: encounter enc-ordinary`,
      ),
    ]);
  });

  it('an opening recorded for a local solo battle', () => {
    const inventory = inventoryOf({
      campaign: `INSERT INTO encounter_battle_openings
        SELECT '${SOLO_MATCH}', encounter_id, campaign_id, opening, digest FROM encounter_battle_openings`,
    });
    expect(codes(inventory)).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          `${SqliteLinkFindingCode.AmbiguousReference} battle ${SOLO_MATCH} has an ordinary opening and another battle record`,
        ),
      ]),
    );
  });

  it('a hosted link whose stored digest does not bind the match request', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE hosted_encounter_links SET digest = '${'0'.repeat(64)}'`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.LinkDigestMismatch} hosted link ${HOSTED_MATCH}`,
      ),
    ]);
    expect(battleOf(inventory, HOSTED_MATCH).hostedEncounterLink).toMatchObject(
      { digestVerified: false },
    );
  });

  it('a hosted match whose request fingerprint changed under the link', () => {
    const inventory = inventoryOf({
      matches: `UPDATE mp_matches SET meta_json =
        json_set(meta_json, '$.coopMission.requestFingerprint', '${'9'.repeat(64)}')`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.LinkDigestMismatch} hosted link ${HOSTED_MATCH}`,
      ),
    ]);
  });

  it('a hosted match configured for another encounter than its link', () => {
    const inventory = inventoryOf({
      matches: `UPDATE mp_matches SET meta_json =
        json_set(meta_json, '$.config.encounterId', 'enc-other')`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.IdentityMismatch} hosted link ${HOSTED_MATCH}: the link names another`,
      ),
    ]);
  });

  it('a hosted link whose mission and session are gone', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE hosted_encounter_links SET mission_id = 'mission-9', session_id = 'sess-9'`,
    });
    expect(
      linksOf(inventory, SqliteLinkKind.HostedLinkToMission)[0].status,
    ).toBe(SqliteLinkStatus.Dangling);
    expect(
      linksOf(inventory, SqliteLinkKind.HostedLinkToCampaignSession)[0].status,
    ).toBe(SqliteLinkStatus.Dangling);
    expect(codes(inventory)).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          `${SqliteLinkFindingCode.IdentityMismatch} hosted link ${HOSTED_MATCH}: the link names another`,
        ),
        expect.stringContaining(SqliteLinkFindingCode.LinkDigestMismatch),
      ]),
    );
  });

  it('a hosted encounter that no longer names its match', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE encounters SET status = 'draft', game_session_id = NULL WHERE id = 'enc-hosted'`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.IdentityMismatch} hosted link ${HOSTED_MATCH}: encounter enc-hosted no longer names the match`,
      ),
    ]);
    expect(
      battleOf(inventory, HOSTED_MATCH).hostedEncounterLink?.encounterState,
    ).toBe(EncounterLinkState.Superseded);
  });

  it('a hosted encounter completed while its match is still active', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE encounters SET status = 'completed' WHERE id = 'enc-hosted'`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.TerminalStateConflict} hosted link ${HOSTED_MATCH}`,
      ),
    ]);
  });

  it('a completed hosted encounter after a terminal or pruned match needs no review', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE encounters SET status = 'completed' WHERE id = 'enc-hosted'`,
      matches: `UPDATE mp_matches SET status = 'completed',
        meta_json = json_set(meta_json, '$.status', 'completed')`,
    });
    expect(codes(inventory)).toEqual([]);
    const pruned = inventoryOf({
      campaign: `UPDATE hosted_encounter_links SET match_id = 'match-pruned';
        UPDATE encounters SET status = 'completed', game_session_id = 'match-pruned'
          WHERE id = 'enc-hosted'`,
    });
    expect(codes(pruned)).toEqual([]);
    expect(linksOf(pruned, SqliteLinkKind.HostedLinkToMatch)[0].status).toBe(
      SqliteLinkStatus.Absent,
    );
    expect(battleOf(pruned, 'match-pruned').hostedEncounterLink).toMatchObject({
      digestVerified: null,
      encounterState: EncounterLinkState.Current,
    });
  });

  it('another encounter that names a hosted match', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE encounters SET game_session_id = '${HOSTED_MATCH}' WHERE id = 'enc-ordinary'`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.AmbiguousReference} hosted link ${HOSTED_MATCH}: another encounter also names the match`,
      ),
    ]);
  });

  it('a hosted link and an ordinary opening for one match', () => {
    const inventory = inventoryOf({
      campaign: `INSERT INTO encounter_battle_openings
        SELECT '${HOSTED_MATCH}', encounter_id, campaign_id, opening, digest FROM encounter_battle_openings`,
    });
    expect(codes(inventory)).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          `${SqliteLinkFindingCode.AmbiguousReference} battle ${HOSTED_MATCH} has an ordinary opening and another battle record`,
        ),
      ]),
    );
  });
});

describe('inventorySqliteLinks checks Phase 5 rule evidence', () => {
  it('a rule decision staged for another host instance', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE campaign_battle_rule_migrations SET instanceId = 'host-2'`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.RuleRecordInconsistent} campaign ${CAMPAIGN}: the rule decision`,
      ),
    ]);
  });

  it('a resolved rule decision on a campaign without rules', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE campaigns SET payload = json_remove(payload, '$.body.houseRules')`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.RuleRecordInconsistent} campaign ${CAMPAIGN}: the rule decision`,
      ),
    ]);
  });

  it('an unreadable rule decision', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE campaign_battle_rule_migrations SET comparison = 'guessed'`,
    });
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.UnparseableRecord} campaign ${CAMPAIGN}: the rule decision`,
      ),
    ]);
  });

  it('a rules receipt that names another command, and an unreadable one', () => {
    const named = inventoryOf({
      campaign: `UPDATE solo_rule_receipts SET receipt = json_set(receipt, '$.commandId', 'rules-9')`,
    });
    expect(codes(named)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.RuleRecordInconsistent} campaign ${CAMPAIGN}: rules receipt rules-1`,
      ),
    ]);
    const unreadable = inventoryOf({
      campaign: `UPDATE solo_rule_receipts SET receipt = 'not json'`,
    });
    expect(codes(unreadable)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.UnparseableRecord} campaign ${CAMPAIGN}: rules receipt rules-1`,
      ),
    ]);
  });

  it('a shared review for a seat the session never bound', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE campaign_rule_reviews SET participant_id = 'player-9'`,
    });
    expect(
      linksOf(inventory, SqliteLinkKind.RuleReviewToParticipant)[0].status,
    ).toBe(SqliteLinkStatus.Dangling);
    expect(codes(inventory)).toEqual([
      expect.stringContaining(
        `${SqliteLinkFindingCode.DanglingReference} ${SqliteLinkKind.RuleReviewToParticipant}`,
      ),
    ]);
  });

  it('rule rows for a campaign that is gone', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE solo_rule_receipts SET campaign_id = 'camp-x';
        UPDATE campaign_rule_reviews SET campaign_id = 'camp-x'`,
    });
    const dangling = linksOf(inventory, SqliteLinkKind.RowToCampaign).filter(
      (link) => link.status === SqliteLinkStatus.Dangling,
    );
    expect(dangling.map((link) => link.from.table).sort()).toEqual([
      'campaign_rule_reviews',
      'solo_rule_receipts',
    ]);
  });

  it('stores that never created a Phase 5 table list it as absent without a blocker', () => {
    // Renaming hides each table from this build exactly as a store that
    // never ran the feature would.
    const inventory = inventoryOf({
      campaign: [
        'encounter_battle_openings',
        'hosted_encounter_links',
        'campaign_battle_rule_migrations',
        'solo_rule_receipts',
        'campaign_rule_reviews',
      ]
        .map((table) => `ALTER TABLE ${table} RENAME TO retired_${table};`)
        .join('\n'),
    });
    expect(codes(inventory)).toEqual([]);
    expect(
      inventory.absentTables.map((entry) => `${entry.store}:${entry.table}`),
    ).toEqual([
      'campaign:campaign_battle_rule_migrations',
      'campaign:campaign_rule_reviews',
      'campaign:encounter_battle_openings',
      'campaign:hosted_encounter_links',
      'campaign:solo_rule_receipts',
    ]);
  });
});

describe('inventorySqliteLinks handle boundary', () => {
  it('refuses any statement SQLite does not report as read-only', () => {
    const dir = mkdtempSync(path.join(root, 'guard-'));
    const copies = openStoreCopies(paths, dir);
    const writable = new Database(copies.campaign.name);
    try {
      expect(() =>
        readOnlyStatement(writable, 'DELETE FROM campaigns'),
      ).toThrow(/read-only/);
      expect(readOnlyStatement(writable, 'SELECT 1').readonly).toBe(true);
    } finally {
      writable.close();
      copies.close();
    }
  });

  it('marks cross-store links unchecked when the match store is not supplied', () => {
    const dir = mkdtempSync(path.join(root, 'one-'));
    const copies = openStoreCopies(paths, dir);
    try {
      const inventory = inventorySqliteLinks({ campaign: copies.campaign });
      expect(inventory.stores).toEqual([SqliteLinkStore.Campaign]);
      expect(linksOf(inventory, SqliteLinkKind.InboxToOutbox)[0].status).toBe(
        SqliteLinkStatus.Unchecked,
      );
      expect(
        linksOf(inventory, SqliteLinkKind.HostedLinkToMatch)[0].status,
      ).toBe(SqliteLinkStatus.Unchecked);
      expect(
        inventory.battles.find((battle) => battle.matchId === HOSTED_MATCH)
          ?.hostedEncounterLink?.digestVerified,
      ).toBeNull();
      expect(codes(inventory)).toEqual([]);
    } finally {
      copies.close();
    }
  });

  it('refuses one handle for both stores and writes nothing', () => {
    const dir = mkdtempSync(path.join(root, 'same-'));
    const copies = openStoreCopies(paths, dir);
    try {
      expect(() =>
        inventorySqliteLinks({
          campaign: copies.campaign,
          matches: copies.campaign,
        }),
      ).toThrow(/separate/);
      const before = sha256(readFileSync(copies.campaign.name));
      const writable = new Database(copies.matches.name);
      const changes = writable.prepare('PRAGMA data_version').pluck().get();
      inventorySqliteLinks({ campaign: copies.campaign, matches: writable });
      expect(writable.prepare('PRAGMA data_version').pluck().get()).toBe(
        changes,
      );
      expect(writable.inTransaction).toBe(false);
      writable.close();
      expect(sha256(readFileSync(copies.campaign.name))).toBe(before);
    } finally {
      copies.close();
    }
  });
});
