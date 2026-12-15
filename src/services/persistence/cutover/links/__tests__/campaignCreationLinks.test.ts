/**
 * A co-op campaign as its creation leaves it, read by the Phase 5 link
 * inventory and the copy rehearsal.
 *
 * The stores are written by their owners: the match create route makes the
 * hosted match that registers the campaign, runs
 * `commitCampaignCreationCheckpoint` and registers the host. The checkpoint
 * binds the GM seat and records each tactical slot's force under the
 * reserved `CAMPAIGN_CREATION_MISSION_ID`. Nothing in that path writes a
 * `campaign_session` row, and the reserved id is not a mission in the
 * envelope, so neither may be read as damage.
 *
 * The damaged cases keep the owner ruling that ambiguity blocks: the
 * reserved id alone proves nothing.
 *
 * @spec openspec/specs/campaign-persistence/spec.md
 * @spec openspec/changes/harden-gm-two-player-campaign-sessions/specs/campaign-management/spec.md
 *   ("Campaign Creation Has an Awaited Authority Checkpoint")
 */
import Database from 'better-sqlite3';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  CAMPAIGN_CREATION_MISSION_ID,
  playerSlotPlaceholderId,
} from '@/lib/campaign/authority/campaignCreationCheckpoint';
import {
  FIXTURE_AT,
  fixtureIdentity,
  seedCoopCampaign,
  vesselRequest,
} from '@/lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import {
  openRouteFixture,
  post,
} from '@/lib/multiplayer/server/__tests__/coopMissionCreate.harness';
import { _resetCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { _resetDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { _resetMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import { claimCampaignSessionForce } from '@/services/campaignPersistence/CampaignSessionForceClaimStore';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { rehearseCutover } from '../../rehearsal/rehearseCutover';
import { inventorySqliteLinks } from '../inventorySqliteLinks';
import {
  type ISqliteLinkInventory,
  SqliteLinkKind,
  SqliteLinkStatus,
} from '../sqliteLinkTypes';
import { type ILinkStorePaths, openCopies } from './linkStores';

const CAMPAIGN = 'coop-created';
/** A mission and the forces `seedCoopCampaign` puts in the envelope. */
const MISSION = 'mission-1';
const PARTICIPANTS = 'campaign_session_participant';
const CLAIMS = 'campaign_session_force_claim';

let root: string;
let paths: ILinkStorePaths;
let sessionId: string;
let hostId: string;
let guestId: string;
let caseIndex = 0;

function resetHosts(): void {
  _resetMatchHostRegistry();
  _resetCampaignHostRegistry();
  _resetDefaultMatchStore();
  _resetDefaultPlayerStore();
}

beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'creation-links-'));
  const source = path.join(root, 'source');
  mkdirSync(source);
  paths = {
    campaignPath: path.join(source, 'campaign.db'),
    matchPath: path.join(source, 'matches.db'),
  };
  resetSQLiteService();
  resetHosts();
  getSQLiteService({ path: paths.campaignPath }).initialize();
  const store = new DurableMatchStore({ path: paths.matchPath });
  _setDefaultMatchStoreForTests(store);
  const quiet = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    const host = fixtureIdentity();
    hostId = host.playerId;
    guestId = fixtureIdentity().playerId;
    const state = await seedCoopCampaign(CAMPAIGN);
    const created = await post(vesselRequest(state), host);
    if (created.status !== 201) throw new Error(JSON.stringify(created.body));
    sessionId = (created.body as { matchId: string }).matchId;
    // A player then takes a seat and claims a force for a mission the
    // envelope holds, as the campaign socket does through these stores.
    const seated = bindCampaignSessionParticipant({
      campaignId: CAMPAIGN,
      sessionId,
      participantId: guestId,
      seat: 'player',
      boundAt: FIXTURE_AT,
    });
    const claimed = claimCampaignSessionForce({
      campaignId: CAMPAIGN,
      sessionId,
      missionId: MISSION,
      forceId: 'force-guest',
      participantId: guestId,
      claimedAt: FIXTURE_AT,
    });
    if (seated.kind !== 'bound' || claimed.kind !== 'claimed')
      throw new Error('the fixture player was not seated');
  } finally {
    quiet.mockRestore();
    resetHosts();
    store.close();
    resetSQLiteService();
  }
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

type Mutation = { campaign?: string; matches?: string };

function inventoryOf(
  mutate: Mutation = {},
  stores: { matches: boolean } = { matches: true },
  from: ILinkStorePaths = paths,
): ISqliteLinkInventory {
  const dir = mkdtempSync(path.join(root, `case-${(caseIndex += 1)}-`));
  const copies = openCopies(from, dir, mutate);
  try {
    return inventorySqliteLinks({
      campaign: copies.campaign,
      ...(stores.matches ? { matches: copies.matches } : {}),
    });
  } finally {
    copies.close();
  }
}

/**
 * The tables whose rows stop a rehearsal: `inspectCopy` turns every finding
 * into a `sqlite-link` blocker and every unchecked link into an
 * `unchecked-link` blocker.
 */
function blockedTables(inventory: ISqliteLinkInventory): string[] {
  return [
    ...new Set([
      ...inventory.findings.flatMap((finding) =>
        finding.refs.map((ref) => ref.table),
      ),
      ...inventory.links
        .filter((link) => link.status === SqliteLinkStatus.Unchecked)
        .map((link) => link.from.table),
    ]),
  ].sort();
}

const statuses = (
  inventory: ISqliteLinkInventory,
  kind: SqliteLinkKind,
): string[] =>
  inventory.links
    .filter((link) => link.kind === kind)
    .map((link) => `${link.targetId}:${link.status}`)
    .sort();

const creationClaims = `mission_id = '${CAMPAIGN_CREATION_MISSION_ID}'`;

async function rehearse(mutate: Mutation = {}) {
  const dir = mkdtempSync(path.join(root, `rehearsal-${(caseIndex += 1)}-`));
  // The output may not sit beside or inside a source.
  const copies = path.join(dir, 'copies');
  mkdirSync(copies);
  const campaign = path.join(copies, 'campaign.db');
  const matches = path.join(copies, 'matches.db');
  copyFileSync(paths.campaignPath, campaign);
  copyFileSync(paths.matchPath, matches);
  for (const [file, sql] of [
    [campaign, mutate.campaign],
    [matches, mutate.matches],
  ] as const) {
    if (!sql) continue;
    const writable = new Database(file);
    writable.exec(sql);
    writable.close();
  }
  const { report } = await rehearseCutover({
    copiesOnly: true,
    writersStopped: true,
    campaign,
    matches,
    browser: null,
    files: null,
    output: path.join(dir, 'results'),
  });
  return report;
}

describe('a co-op campaign as creation leaves it', () => {
  it('holds exactly what the creation checkpoint and the stores wrote', () => {
    const db = new Database(paths.campaignPath, { readonly: true });
    try {
      // Nothing in creation records a session row.
      expect(db.prepare('SELECT * FROM campaign_session').all()).toEqual([]);
      expect(
        db
          .prepare(
            `SELECT participant_id, seat FROM ${PARTICIPANTS} ORDER BY seat`,
          )
          .all(),
      ).toEqual([
        { participant_id: hostId, seat: 'gm' },
        { participant_id: guestId, seat: 'player' },
      ]);
      expect(
        db
          .prepare(
            `SELECT session_id, mission_id, force_id, participant_id
               FROM ${CLAIMS} ORDER BY mission_id, force_id`,
          )
          .all(),
      ).toEqual([
        {
          session_id: sessionId,
          mission_id: CAMPAIGN_CREATION_MISSION_ID,
          force_id: 'force-guest',
          participant_id: playerSlotPlaceholderId(1),
        },
        {
          session_id: sessionId,
          mission_id: CAMPAIGN_CREATION_MISSION_ID,
          force_id: 'force-host',
          participant_id: playerSlotPlaceholderId(2),
        },
        {
          session_id: sessionId,
          mission_id: MISSION,
          force_id: 'force-guest',
          participant_id: guestId,
        },
      ]);
    } finally {
      db.close();
    }
  });

  it('has no link finding: the session is the hosted match that registers the campaign and the reserved id is creation, not a mission', () => {
    const inventory = inventoryOf();

    expect(
      inventory.findings.map((finding) => `${finding.code} ${finding.detail}`),
    ).toEqual([]);
    expect(inventory.counts.links).toMatchObject({
      dangling: 0,
      ambiguous: 0,
      unchecked: 0,
    });
    // The ordinary claim is still a mission claim, and still resolves.
    expect(statuses(inventory, SqliteLinkKind.ForceClaimToCreation)).toEqual(
      Array(2).fill(
        `${CAMPAIGN_CREATION_MISSION_ID}:${SqliteLinkStatus.Resolved}`,
      ),
    );
    expect(statuses(inventory, SqliteLinkKind.ForceClaimToMission)).toContain(
      `${MISSION}:${SqliteLinkStatus.Resolved}`,
    );
    expect(statuses(inventory, SqliteLinkKind.ForceClaimToForce)).toEqual([
      `force-guest:${SqliteLinkStatus.Resolved}`,
      `force-guest:${SqliteLinkStatus.Resolved}`,
      `force-host:${SqliteLinkStatus.Resolved}`,
    ]);
  });

  it('rehearses without a link blocker and leaves only the rule decision for review', async () => {
    const report = await rehearse();

    expect(report.blockers).toEqual([]);
    expect(report).toMatchObject({
      clean: true,
      repeated: true,
      reviewRequired: [CAMPAIGN],
      campaigns: [
        { campaignId: CAMPAIGN, status: 'unknown', unclaimed: false },
      ],
    });
    for (const stage of [report.stages.restored, report.stages.converted]) {
      expect(stage.links).toMatchObject({ dangling: 0, unchecked: 0 });
      expect(stage.access.counts.sessions).toEqual({
        hosted: 1,
        withoutMatch: 0,
      });
    }
  });
});

describe('damage that must keep blocking', () => {
  it('a claim under the reserved id that no tactical slot holds', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE ${CLAIMS} SET participant_id = 'pid_squatter'
        WHERE ${creationClaims} AND force_id = 'force-host'`,
    });
    expect(blockedTables(inventory)).toEqual([CLAIMS]);
    expect(inventory.findings).toHaveLength(1);
  });

  it('a creation claim in a session that never seated a GM', () => {
    const inventory = inventoryOf({
      campaign: `DELETE FROM ${PARTICIPANTS} WHERE seat = 'gm'`,
    });
    expect(blockedTables(inventory)).toEqual([CLAIMS]);
    expect(inventory.findings).toHaveLength(2);
  });

  it('a reserved id that is also a mission in the envelope', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE campaigns SET payload = json_insert(payload,
        '$.body.missions[#]', json_array('${CAMPAIGN_CREATION_MISSION_ID}',
          json_object('id', '${CAMPAIGN_CREATION_MISSION_ID}', 'name', 'Raid')))`,
    });
    expect(inventory.campaigns[0].missionIds).toContain(
      CAMPAIGN_CREATION_MISSION_ID,
    );
    expect(blockedTables(inventory)).toContain(CLAIMS);
    expect(inventory.findings).toHaveLength(2);
  });

  it('a creation claim on a force the envelope does not hold', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE ${CLAIMS} SET force_id = 'force-gone'
        WHERE ${creationClaims} AND force_id = 'force-host'`,
    });
    expect(statuses(inventory, SqliteLinkKind.ForceClaimToForce)).toContain(
      `force-gone:${SqliteLinkStatus.Dangling}`,
    );
    expect(blockedTables(inventory)).toEqual([CLAIMS]);
    expect(inventory.findings).toHaveLength(1);
  });

  it('an ordinary claim on a mission the envelope does not hold', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE ${CLAIMS} SET mission_id = 'mission-gone'
        WHERE mission_id = '${MISSION}'`,
    });
    expect(statuses(inventory, SqliteLinkKind.ForceClaimToMission)).toContain(
      `mission-gone:${SqliteLinkStatus.Dangling}`,
    );
    expect(blockedTables(inventory)).toEqual([CLAIMS]);
    expect(inventory.findings).toHaveLength(1);
  });

  it.each([
    ['the hosted match is gone', 'DELETE FROM mp_matches'],
    [
      'the hosted match registers another campaign',
      `UPDATE mp_matches SET meta_json = json_set(meta_json,
         '$.coopCampaign.campaignId', 'another-campaign')`,
    ],
    [
      'the hosted match registers no campaign',
      `UPDATE mp_matches SET meta_json = json_remove(meta_json, '$.coopCampaign')`,
    ],
  ])('a session with no record and no registration: %s', (_, matches) => {
    const inventory = inventoryOf({ matches });
    expect(blockedTables(inventory)).toEqual(
      expect.arrayContaining([CLAIMS, PARTICIPANTS]),
    );
    // Two seats and three claims name the session.
    expect(
      statuses(inventory, SqliteLinkKind.SessionToCampaignSession),
    ).toEqual(Array(5).fill(`${sessionId}:${SqliteLinkStatus.Dangling}`));
  });

  it('session rows that name a session other than the hosted match', () => {
    const inventory = inventoryOf({
      campaign: `UPDATE ${PARTICIPANTS} SET session_id = 'session-elsewhere';
        UPDATE ${CLAIMS} SET session_id = 'session-elsewhere'`,
    });
    expect(
      statuses(inventory, SqliteLinkKind.SessionToCampaignSession),
    ).toEqual(Array(5).fill(`session-elsewhere:${SqliteLinkStatus.Dangling}`));
  });

  it('a session that cannot be checked because the match store was not supplied', () => {
    const inventory = inventoryOf({}, { matches: false });
    expect(blockedTables(inventory)).toEqual(
      expect.arrayContaining([CLAIMS, PARTICIPANTS]),
    );
    expect(
      statuses(inventory, SqliteLinkKind.SessionToCampaignSession).filter(
        (status) => status.endsWith(`:${SqliteLinkStatus.Resolved}`),
      ),
    ).toEqual([]);
  });

  it('still stops the rehearsal', async () => {
    const report = await rehearse({
      campaign: `UPDATE ${CLAIMS} SET participant_id = 'pid_squatter'
        WHERE ${creationClaims} AND force_id = 'force-host'`,
    });
    expect(report.clean).toBe(false);
    expect(report.activationReady).toBe(false);
    expect(report.blockers).toEqual([
      { code: 'sqlite-link', reason: 'dangling-reference' },
    ]);
  });
});

describe('the same session once a co-op mission is launched', () => {
  let launched: ILinkStorePaths;
  let launchedSession: string;

  beforeAll(async () => {
    const quiet = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const fixture = await openRouteFixture();
    try {
      const mission = await post(fixture.request, fixture.host);
      if (mission.status !== 201) throw new Error(JSON.stringify(mission.body));
      launchedSession = fixture.entry.matchId;
      const dir = path.join(root, 'launched');
      mkdirSync(dir);
      launched = {
        campaignPath: path.join(dir, 'campaign.db'),
        matchPath: path.join(dir, 'matches.db'),
      };
      // Both stores are still open: fold each write-ahead log into its file
      // and copy the file before anything else can write.
      for (const [db, file] of [
        [getSQLiteService().getDatabase(), launched.campaignPath],
        [fixture.store.getDatabase(), launched.matchPath],
      ] as const) {
        db.pragma('wal_checkpoint(TRUNCATE)');
        copyFileSync(db.name, file);
      }
    } finally {
      await fixture.close();
      quiet.mockRestore();
    }
  });

  it('has no link finding: the mission match names the session its campaign registered', () => {
    const inventory = inventoryOf({}, { matches: true }, launched);

    expect(
      inventory.findings.map((finding) => `${finding.code} ${finding.detail}`),
    ).toEqual([]);
    expect(statuses(inventory, SqliteLinkKind.MatchToCampaignSession)).toEqual([
      `${launchedSession}:${SqliteLinkStatus.Resolved}`,
    ]);
    expect(statuses(inventory, SqliteLinkKind.MatchToMission)).toEqual([
      `${MISSION}:${SqliteLinkStatus.Resolved}`,
    ]);
  });

  it('still blocks a mission match whose session is neither recorded nor registered', () => {
    const inventory = inventoryOf(
      {
        matches: `UPDATE mp_matches SET meta_json = json_set(meta_json,
          '$.coopMission.sessionId', 'session-elsewhere')
          WHERE json_extract(meta_json, '$.coopMission.missionId') IS NOT NULL`,
      },
      { matches: true },
      launched,
    );
    expect(statuses(inventory, SqliteLinkKind.MatchToCampaignSession)).toEqual([
      `session-elsewhere:${SqliteLinkStatus.Dangling}`,
    ]);
    expect(blockedTables(inventory)).toContain('mp_matches');
  });
});
