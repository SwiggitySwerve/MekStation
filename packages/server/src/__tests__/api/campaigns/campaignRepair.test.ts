/**
 * A damaged campaign is only read, and a repair makes a new campaign from its
 * last good save: through the real routes, on copies of the shapes that damage
 * a campaign.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body } from 'node-mocks-http';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

import type { ICampaignRepairResponse } from '@/types/campaign/CampaignRepair';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { refuseCoopStartOnDamagedCampaign } from '@/api-routes/campaignCoopLifecycleBlock';
import { writeCampaignBackup } from '@/lib/campaign/authority/campaignBackupFiles';
import { readCampaignJournalState } from '@/lib/campaign/authority/campaignRecordJournalState';
import { campaignSnapshotCommand } from '@/lib/campaign/authority/campaignSourceGenesis';
import { creditBattlePilots } from '@/lib/campaign/battle/creditBattlePilots';
import {
  planCoopBattle,
  planSavedBattle,
} from '@/lib/campaign/coop/coopBattleResult';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { deserializeCampaignBody } from '@/lib/campaign/persistence/serializeCampaign';
import { campaignPilotRecords } from '@/lib/campaign/personnel/campaignPilotRecords';
import {
  toJournalBatch,
  type ICampaignJournalEnvelope,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { resolveCampaignSeed } from '@/lib/campaign/utils/campaignRng';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  saveCoopRecord,
  writableCoopRecord,
} from '@/lib/multiplayer/server/coopCampaignRecord';
import idHandler from '@/pages/api/campaigns/[id]';
import adoptHandler from '@/pages/api/campaigns/[id]/adopt';
import correctionHandler from '@/pages/api/campaigns/[id]/battle-corrections';
import repairHandler from '@/pages/api/campaigns/[id]/repair';
import sharedHandler from '@/pages/api/campaigns/[id]/shared-log';
import pilotHandler from '@/pages/api/pilots/[id]';
import trainHandler from '@/pages/api/pilots/[id]/improve-gunnery';
import pilotTraining from '@/pages/api/pilots/[id]/improve-piloting';
import rosterHandler from '@/pages/api/pilots/campaign-roster';
import {
  campaignSaveNow,
  readSaveBeforeBattle,
} from '@/services/campaignPersistence/CampaignBattleSaves';
import {
  readCampaign,
  listCampaignSummaries,
  saveCampaign,
  storeRedeemedReplica,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { readCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getPilotRepository, getPilotService } from '@/services/pilots';
import { applyCampaignPilotRecords } from '@/services/pilots/campaignPilotRecords';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay';
import { PilotType } from '@/types/pilot';

import { useCampaignE2eEnvironment } from './campaignE2eEnvironment';

jest.mock('@/lib/campaign/sync/campaignJournalAuthorityEnabled', () => ({
  isCampaignJournalAuthorityEnabled: () => true,
}));
const mockLive = jest.fn();
const mockEnd = jest.fn();
const mockMatches = jest.fn();
jest.mock('@/lib/multiplayer/server/CampaignHostRegistry', () => ({
  getCampaignHostRegistry: () => ({
    liveEntryFor: mockLive,
    endIdleSession: mockEnd,
    getOrCreate: async () => null,
  }),
}));
jest.mock('@/lib/multiplayer/server/getDefaultMatchStore', () => ({
  getDefaultMatchStore: () => ({ listMatches: mockMatches }),
}));
useCampaignE2eEnvironment();

const ID = 'damaged';
const WHOLE = { CT: 10, LT: 8 };
let folder: string;
let pilotId: string;

beforeEach(() => {
  mockLive.mockReset().mockReturnValue(null);
  mockEnd.mockReset().mockResolvedValue('ended');
  mockMatches.mockReset().mockResolvedValue([]);
  folder = fs.mkdtempSync(path.join(tmpdir(), 'campaign-repair-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(folder, 'mekstation.db') }).initialize();
  pilotId = getPilotService().createPilot({
    identity: { name: 'Natasha' },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
  }).id!;
});
afterEach(() => {
  resetSQLiteService();
  fs.rmSync(folder, { recursive: true, force: true });
});

const db = () => getSQLiteService().getDatabase();

async function call<T>(
  handler: (req: NextApiRequest, res: NextApiResponse) => unknown,
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  body?: unknown,
  id = ID,
): Promise<{ status: number; body: T }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id },
    ...(body ? { body: body as Body } : {}),
  });
  await handler(req, res);
  const sent = res._getData() as string;
  return { status: res._getStatusCode(), body: sent && JSON.parse(sent) };
}

const record = (id = ID): SerializedCampaign => {
  const read = readCampaign(id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
};
const vaultPilot = () => getPilotRepository().getById(pilotId)!;
const ids = (list: readonly { matchId: string }[] | undefined) =>
  (list ?? []).map(({ matchId }) => matchId);

async function put(body: SerializedCampaign['body'], id = ID): Promise<void> {
  const now = readCampaign(id);
  const baseVersion = now.kind === 'ok' ? now.record.version : 0;
  const envelope = {
    ...(now.kind === 'ok' ? now.record : first()),
    body,
  };
  const saved = await call<{ error?: string }>(
    idHandler,
    'PUT',
    { envelope, baseVersion },
    id,
  );
  if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));
}

function first(): SerializedCampaign {
  const campaign = buildPopulatedCampaign();
  const root = campaign.forces.get(campaign.rootForceId)!;
  return buildSerializedCampaign(
    {
      ...campaign,
      id: ID,
      forces: new Map([[root.id, { ...root, unitIds: ['unit-a'] }]]),
      unitMaxStates: {
        'unit-a': {
          maxArmorPerLocation: WHOLE,
          maxStructurePerLocation: WHOLE,
          maxAmmoPerBin: {},
        },
      },
    } as unknown as typeof campaign,
    'device',
    1,
    {
      campaignId: ID,
      units: [
        {
          unitId: 'unit-a',
          unitRef: 'locust-lct-1v',
          unitSource: 'canonical',
          unitName: 'Locust LCT-1V',
          chassisVariant: 'LCT-1V',
          readiness: 'Ready',
          pilotId,
        },
      ],
      pilots: [
        {
          pilotId,
          pilotName: 'Natasha',
          status: CampaignPilotStatus.Active,
          wounds: 0,
          recoveryTime: 0,
          xp: 0,
          campaignXpEarned: 0,
          campaignKills: 0,
          campaignMissions: 0,
          primaryRole: CampaignPersonnelRole.PILOT,
          rankIndex: 0,
          hireDate: '3025-01-01T00:00:00.000Z',
          injuries: [],
        },
      ],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    } as unknown as Parameters<typeof buildSerializedCampaign>[3],
  );
}

/** The company's Locust is destroyed and its pilot dies; the enemy wins. */
function lostBattle(matchId: string, crew = pilotId): ICombatOutcome {
  const unit = (unitId: string, side: GameSide, lost: boolean) => ({
    unitId,
    side,
    destroyed: lost,
    finalStatus: lost ? UnitFinalStatus.Destroyed : UnitFinalStatus.Intact,
    armorRemaining: lost ? { CT: 0, LT: 0 } : WHOLE,
    internalsRemaining: lost ? { CT: 0, LT: 3 } : WHOLE,
    destroyedLocations: lost ? ['CT'] : [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: {},
    ...(side === GameSide.Player && { pilotRef: crew }),
    pilotState: {
      conscious: !lost,
      wounds: lost ? 6 : 0,
      killed: lost,
      finalStatus: lost ? PilotFinalStatus.KIA : PilotFinalStatus.Active,
    },
  });
  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: null,
    scenarioId: null,
    endReason: CombatEndReason.Destruction,
    report: {
      version: 1,
      matchId,
      winner: GameSide.Opponent,
      reason: 'destruction',
      turnCount: 4,
      units: [
        {
          unitId: 'unit-a',
          side: GameSide.Player,
          designation: 'Locust LCT-1V',
          damageDealt: 3,
          damageReceived: 30,
          kills: 0,
          heatProblems: 0,
          physicalAttacks: 0,
          xpPending: true,
        },
      ],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [
      unit('unit-a', GameSide.Player, true),
      {
        ...unit('ally-a', GameSide.Player, true),
        pilotRef: undefined,
        playedBy: 'computer',
      },
      unit('enemy-a', GameSide.Opponent, false),
    ],
    capturedAt: '2026-12-24T12:00:00.000Z',
  };
}

/** Counts a battle as the browser does: the pilots first, then the campaign. */
async function count(outcome: ICombatOutcome, id = ID): Promise<void> {
  const repository = getPilotRepository();
  const pilots = record(id).body.rosterProjection!.pilots.map(
    (entry) => repository.getById(entry.pilotId)!,
  );
  const settled = planCoopBattle(
    record(id),
    outcome,
    pilots,
    '2026-12-24T12:01:00.000Z',
  );
  creditBattlePilots(repository, pilots, settled.plan, settled.roster);
  await put(settled.body, id);
  applyCampaignPilotRecords(
    getSQLiteService().getDatabase(),
    campaignPilotRecords(id, settled.roster),
  );
}

/** Everything stored of the damaged campaign, byte for byte. */
const stored = (id = ID) =>
  [
    'SELECT * FROM campaigns WHERE id = ?',
    `SELECT * FROM event_journal_events WHERE stream_id = ?
      ORDER BY stream_revision`,
    'SELECT * FROM event_journal_stream_heads WHERE stream_id = ?',
    'SELECT * FROM campaign_battle_saves WHERE campaign_id = ?',
    'SELECT * FROM campaign_unit_construction WHERE campaign_id = ?',
    'SELECT * FROM campaign_unit_assignment WHERE campaign_id = ?',
    'SELECT * FROM campaign_authority_migration WHERE campaign_id = ?',
  ].map((sql) => db().prepare(sql).all(id));

const look = async (id = ID) =>
  (await call<ICampaignRepairResponse>(repairHandler, 'GET', undefined, id))
    .body.repair;

/** Repairs from the save the player was shown; the new campaign. */
async function repair(id = ID): Promise<SerializedCampaign> {
  const save = (await look(id))!.save!;
  const made = await call<{ campaignId: string }>(
    repairHandler,
    'POST',
    {
      source: save.source,
      version: save.version,
    },
    id,
  );
  expect(made).toMatchObject({ status: 200 });
  return record(made.body.campaignId);
}

/** The PUT a page still open from before the damage sends. */
const saveOver = (now: SerializedCampaign) =>
  call<{ kind?: string; error: string }>(idHandler, 'PUT', {
    envelope: now,
    baseVersion: now.version,
  });

/** A saved record of which the end is missing, as after a full disk. */
function cutOff(id = ID): void {
  db()
    .prepare(
      'UPDATE campaigns SET payload = substr(payload, 1, length(payload) / 2) WHERE id = ?',
    )
    .run(id);
}

/** Changes a stored step of the log, past the trigger that forbids it. */
function changeStep(set: string, revision: number, ...values: unknown[]): void {
  const name = 'event_journal_events_no_update';
  const { sql } = db()
    .prepare('SELECT sql FROM sqlite_master WHERE name = ?')
    .get(name) as { sql: string };
  db().exec(`DROP TRIGGER ${name}`);
  db()
    .prepare(
      `UPDATE event_journal_events SET ${set}
        WHERE stream_id = ? AND stream_revision = ?`,
    )
    .run(...values, ID, revision);
  db().exec(sql);
}

/** Two battles counted, then a day and money on top. */
async function play(): Promise<void> {
  await put(first().body);
  await count(lostBattle('battle-1'));
  await count(lostBattle('battle-2'));
  const { body } = record();
  await put({ ...body, currentDate: '3025-07-15T00:00:00.000Z' });
}

it('has nothing to repair on a sound campaign or one that is not here', async () => {
  expect(await look()).toBeNull();
  await play();
  expect(await look()).toBeNull();
  expect(
    await call(repairHandler, 'POST', { source: 'record', version: 4 }),
  ).toMatchObject({ status: 404 });
});

it('repairs a cut off record from the save before the last battle', async () => {
  await play();
  const before = record();
  cutOff();
  const damaged = stored();

  // Nothing writes over it, also not the page that has the last good state.
  const refused = await saveOver(before);
  expect(refused).toMatchObject({ status: 409, body: { kind: 'blocked' } });
  expect(refused.body.error).toMatch(/damaged .*cannot be saved/);
  expect(stored()).toEqual(damaged);

  const shown = (await look())!;
  expect(shown).toMatchObject({
    damage: 'record',
    name: before.body.name,
    repaired: null,
    save: {
      source: 'battle',
      date: first().body.currentDate,
      lastBattle: { countedOn: expect.any(String) },
      lost: {
        backTo: first().body.currentDate,
        from: '3025-07-15T00:00:00.000Z',
        battleIds: [],
        recountedBattleIds: ['battle-2'],
      },
    },
  });

  const repaired = await repair();
  expect(stored()).toEqual(damaged);
  expect(repaired.campaignId).not.toBe(ID);
  expect(repaired.body).toMatchObject({
    id: repaired.campaignId,
    name: `${before.body.name} (Repaired)`,
    currentDate: first().body.currentDate,
    rngSeed: resolveCampaignSeed(before.body),
    processedBattleIds: ['battle-1'],
    rosterProjection: { campaignId: repaired.campaignId },
    battleCorrections: [{ repairOf: { campaignId: ID } }],
    houseRules: before.body.houseRules,
  });
  expect(ids(repaired.body.pendingBattleOutcomes)).toEqual(['battle-2']);
  // A sound campaign of its own: its log is whole and it takes saves.
  expect(await look(repaired.campaignId)).toBeNull();
  expect(readCampaignJournalState(db(), repaired.campaignId).balance).toBe(
    repaired.body.finances.balance,
  );
  expect(
    readCampaignUnitConstruction(db(), repaired.campaignId, 'unit-a')?.data,
  ).toBe(readCampaignUnitConstruction(db(), ID, 'unit-a')?.data);
  expect(
    await call(
      idHandler,
      'PUT',
      { envelope: repaired, baseVersion: repaired.version },
      repaired.campaignId,
    ),
  ).toMatchObject({ status: 200 });

  // The damaged one goes when the player deletes it, and only then.
  expect(db().prepare('SELECT count(*) FROM campaigns').pluck().get()).toBe(2);
  expect((await call(idHandler, 'DELETE')).status).toBe(204);
  expect(record(repaired.campaignId).version).toBe(repaired.version + 1);
});

it("counts the last battle and its pilot's experience once", async () => {
  await put(first().body);
  await count(lostBattle('battle-1'));
  const once = vaultPilot();
  cutOff();
  const repaired = await repair();
  expect(vaultPilot().battleRecords).toEqual(once.battleRecords);

  await count(repaired.body.pendingBattleOutcomes![0]!, repaired.campaignId);
  const again = vaultPilot();
  expect(again.battleRecords).toEqual(once.battleRecords);
  expect(again.career).toMatchObject({
    xp: once.career!.xp,
    totalXpEarned: once.career!.totalXpEarned,
  });
  expect(record(repaired.campaignId).body.processedBattleIds).toEqual([
    'battle-1',
  ]);
});

describe.each([
  [
    'a step in the middle changed',
    'payload_json = replace(payload_json, ?, ?)',
    ['"balance":', '"balance":1'],
  ],
  ['a step whose hash is wrong', 'event_digest = ?', ['0'.repeat(64)]],
  ['a step nobody can read', 'payload_json = ?', ['{"campaignEvent":']],
])('a log with %s', (_name, set, values) => {
  beforeEach(async () => {
    await play();
    changeStep(set, 2, ...values);
  });

  it('is repaired without losing anything but the old log', async () => {
    const before = record();
    const damaged = stored();
    expect(await saveOver(before)).toMatchObject({
      status: 409,
      body: { kind: 'blocked' },
    });
    // It still opens.
    expect((await call(idHandler, 'GET')).status).toBe(200);
    const shown = (await look())!;
    expect(shown.detail).toMatch(/Step 2 of the 4/);
    expect(shown).toMatchObject({
      damage: 'history',
      save: {
        source: 'record',
        date: before.body.currentDate,
        lost: {
          battleIds: [],
          recountedBattleIds: [],
          balanceChange: 0,
          transactions: 0,
          pilots: [],
          units: [],
          missions: [],
        },
      },
    });

    const pilot = vaultPilot();
    const repaired = await repair();
    expect(stored()).toEqual(damaged);
    const { rosterProjection: roster, ...rest } = before.body;
    expect(repaired.body).toMatchObject({
      ...rest,
      id: repaired.campaignId,
      name: `${rest.name} (Repaired)`,
      battleCorrections: [{ repairOf: { campaignId: ID } }],
    });
    expect(repaired.body.rosterProjection!.pilots).toEqual(roster!.pilots);
    expect(await look(repaired.campaignId)).toBeNull();
    // What the pilot brought home already is not credited a second time.
    applyCampaignPilotRecords(
      db(),
      campaignPilotRecords(
        repaired.campaignId,
        repaired.body.rosterProjection!.pilots as never,
      ),
    );
    expect(vaultPilot().career).toEqual(pilot.career);
  });
});

it('takes what only the log holds from the newest whole snapshot', async () => {
  await play();
  const whole = readCampaignJournalState(db(), ID);
  changeStep('payload_json = ?', 1, '{');
  const repaired = await repair();
  const { salvagePool, contracts, pilots, houseRules } = whole;
  expect(readCampaignJournalState(db(), repaired.campaignId)).toMatchObject({
    salvagePool,
    contracts,
    pilots,
    houseRules,
  });
});

it('makes one campaign for two pages, and another once that is deleted', async () => {
  await play();
  cutOff();
  const { save } = (await look())!;
  const ask = () =>
    call<{ campaignId: string }>(repairHandler, 'POST', {
      source: save!.source,
      version: save!.version,
    });
  const [one, two] = await Promise.all([ask(), ask()]);
  expect(one.body.campaignId).toBe(two.body.campaignId);
  expect((await look())!.repaired).toEqual({
    campaignId: one.body.campaignId,
    name: expect.stringMatching(/ \(Repaired\)$/),
  });
  const xp = vaultPilot().career;

  await call(idHandler, 'DELETE', undefined, one.body.campaignId);
  expect((await look())!.repaired).toBeNull();
  const third = await ask();
  expect(third.status).toBe(200);
  expect(third.body.campaignId).not.toBe(one.body.campaignId);
  expect(vaultPilot().career).toEqual(xp);
});

it('answers nothing when the good save is another one by now', async () => {
  await play();
  cutOff();
  const { save } = (await look())!;
  const asked = await call<{ error: string }>(repairHandler, 'POST', {
    source: save!.source,
    version: save!.version - 1,
  });
  expect(asked.status).toBe(409);
  expect(db().prepare('SELECT count(*) FROM campaigns').pluck().get()).toBe(1);
});

it('goes past kept saves that are damaged too, and says so when none is left', async () => {
  await play();
  const newest = db()
    .prepare('SELECT max(version) FROM campaign_battle_saves')
    .pluck();
  const breakNewest = () =>
    db()
      .prepare('UPDATE campaign_battle_saves SET save = ? WHERE version = ?')
      .run(Buffer.from('no'), newest.get());
  breakNewest();
  cutOff();
  const older = (await look())!.save!;
  expect(older).toMatchObject({
    source: 'battle',
    lastBattle: null,
    lost: { battleIds: ['battle-2'], recountedBattleIds: ['battle-1'] },
  });
  db().prepare("UPDATE campaign_battle_saves SET save = X'00'").run();
  expect(await look()).toMatchObject({
    damage: 'record',
    save: null,
    detail: expect.stringMatching(
      /no usable save was found on the host computer/i,
    ),
  });
  expect(
    await call(repairHandler, 'POST', { source: 'battle', version: 1 }),
  ).toMatchObject({ status: 404 });
});

it('uses the backup file when it is the newest save', async () => {
  await put(first().body);
  writeCampaignBackup(db(), {
    ...campaignSaveNow(db(), ID)!,
    madeAt: '2026-12-25T10:00:00.000Z',
  });
  cutOff();
  expect((await look())!.save).toMatchObject({
    source: 'backup',
    savedAt: '2026-12-25T10:00:00.000Z',
  });
  expect((await repair()).body.pendingBattleOutcomes ?? []).toEqual([]);
});

it("keeps a newer version's campaign as it is and offers no repair", async () => {
  await play();
  const now = record();
  const { version } = now;
  const newer = {
    ...now,
    schemaVersion: 99,
    body: { ...now.body, moonBases: [{ name: 'Luthien' }] },
  };
  db()
    .prepare('UPDATE campaigns SET payload = ? WHERE id = ?')
    .run(JSON.stringify(newer), ID);
  const kept = stored();
  expect(await look()).toMatchObject({
    damage: 'newer',
    detail: expect.stringMatching(/newer version of MekStation/),
    save: null,
  });
  expect(await saveOver({ ...now, version })).toMatchObject({ status: 409 });
  expect(
    await call(repairHandler, 'POST', { source: 'record', version }),
  ).toMatchObject({ status: 404 });
  expect(stored()).toEqual(kept);
});

it('leaves a log alone that holds a step of a newer version', async () => {
  await play();
  const command = campaignSnapshotCommand({
    envelope: record(),
    purpose: 'checkpoint',
    sequence: 4,
    occurredAt: '2026-12-25T10:00:00.000Z',
  });
  if (command.kind !== 'ready') throw new Error(command.kind);
  const batch = toJournalBatch(command);
  await new SQLiteEventJournal<ICampaignJournalEnvelope>(
    db(),
    () => '2026-12-25T10:00:00.000Z',
  ).append({
    ...batch,
    events: batch.events.map((event) => ({
      ...event,
      eventType: 'MoonBaseBuilt',
    })),
  });
  expect(await look()).toMatchObject({ damage: 'newer', save: null });
  expect(await saveOver(record())).toMatchObject({ status: 409 });
  // The independently verified newer step still protects a truncated row.
  cutOff();
  const info = await look();
  const made = await call(repairHandler, 'POST', {
    source: 'battle',
    version: 2,
  });
  expect([info?.damage, info?.save?.source, made.status]).toEqual([
    'newer',
    undefined,
    404,
  ]);
});

it('keeps a key it does not know when it repairs', async () => {
  await play();
  const now = record();
  db()
    .prepare('UPDATE campaigns SET payload = ? WHERE id = ?')
    .run(
      JSON.stringify({ ...now, body: { ...now.body, moonBases: ['Luthien'] } }),
      ID,
    );
  expect(await look()).toBeNull();
  changeStep('payload_json = ?', 2, '{');
  expect((await repair()).body).toMatchObject({ moonBases: ['Luthien'] });
});

describe('a co-op campaign', () => {
  const session = { mode: 'host', matchId: 'm' } as never;
  beforeEach(async () => {
    await play();
    const { body } = record();
    await put({ ...body, coopSession: session });
    changeStep('payload_json = ?', 2, '{');
  });

  it('waits for the session that runs', async () => {
    mockLive.mockReturnValue({ matchId: 'm' });
    const { save } = (await look())!;
    const asked = await call<{ error: string }>(repairHandler, 'POST', {
      source: save!.source,
      version: save!.version,
    });
    expect(asked).toMatchObject({
      status: 409,
      body: { error: expect.stringMatching(/session .* is running/) },
    });
    expect((await look())!.repaired).toBeNull();
  });

  it('ends the session left open, so no friend goes on in the damaged one', async () => {
    mockMatches.mockResolvedValue([
      { matchId: 'm', coopCampaign: { campaignId: ID } },
      {
        matchId: 'over',
        coopCampaign: { campaignId: ID },
        coopSessionEndedAt: 'then',
      },
      { matchId: 'other', coopCampaign: { campaignId: 'else' } },
    ]);
    const repaired = await repair();
    expect(mockEnd.mock.calls).toEqual([['m', ID]]);
    expect(repaired.body.coopSession).toBeUndefined();
    expect(repaired.campaignId).not.toBe(ID);
  });

  it('is not repaired while one of its battles is fought', async () => {
    mockMatches.mockResolvedValue([
      { matchId: 'm', coopCampaign: { campaignId: ID } },
    ]);
    mockEnd.mockResolvedValue('battle-in-progress');
    const { save } = (await look())!;
    expect(
      await call(repairHandler, 'POST', {
        source: save!.source,
        version: save!.version,
      }),
    ).toMatchObject({ status: 409 });
  });

  it('cannot be hosted again, and the repaired one can', async () => {
    const start = async (id: string) => {
      const { res } = createMocks<NextApiRequest, NextApiResponse>();
      return (await refuseCoopStartOnDamagedCampaign(res, id))
        ? res._getStatusCode()
        : null;
    };
    expect(await start(ID)).toBe(409);
    expect(await start((await repair()).campaignId)).toBeNull();
  });
});

const xpRows = () =>
  db().prepare('SELECT * FROM pilot_campaign_xp WHERE campaign_id=?').all(ID);
const history = () =>
  vaultPilot().battleRecords?.map(({ matchId, campaignId }) => [
    matchId,
    campaignId,
  ]);
it('history-only re-repair after deleting copy has battle records', async () => {
  await play();
  changeStep('event_digest = ?', 2, '0'.repeat(64));
  const one = await repair();
  await call(idHandler, 'DELETE', undefined, one.campaignId);
  const two = await repair();
  expect(two.campaignId).not.toBe(one.campaignId);
  expect(history()).toEqual([['battle-1', ID]]);
  expect(two.body.battleCorrections).toMatchObject([
    { repairOf: { campaignId: ID } },
  ]);
});

function damageNewest(
  part:
    | 'authority'
    | 'design'
    | 'id'
    | 'forces'
    | 'schema'
    | 'version'
    | 'outcome'
    | 'roster'
    | 'pilot'
    | 'standings'
    | 'missing design row'
    | 'design tables'
    | 'different design'
    | 'missing design envelope'
    | 'originDeviceId'
    | 'factionId'
    | 'roster missions'
    | 'missing pilots'
    | 'invalid start date'
    | 'invalid transaction date'
    | 'invalid roster XP'
    | 'null report units'
    | 'missing pilot state'
    | 'missing component damage'
    | 'null location damage'
    | 'invalid kill count'
    | 'no deltas'
    | 'missing player delta'
    | 'wrong side'
    | 'duplicate player delta'
    | 'damaged second result'
    | 'incomplete launch manifest'
    | 'legacy result'
    | 'wrong match'
    | 'wrong report'
    | 'null pilot receipt'
    | 'malformed pilot total'
    | 'unrelated result'
    | 'null force'
    | 'null standing'
    | 'deployed units',
) {
  const raw = db()
    .prepare('select save from campaign_battle_saves where version=2')
    .pluck()
    .get() as Buffer;
  const bad = JSON.parse(gunzipSync(raw).toString());
  if (part === 'invalid start date')
    bad.record.body.campaignStartDate = '3025-14-30T00:00:00.000Z';
  if (part === 'invalid transaction date')
    bad.record.body.finances.transactions[0].date = '3025-18-80';
  if (part === 'invalid roster XP')
    bad.record.body.rosterProjection.pilots[0].campaignXpEarned = {};
  if (part === 'null report units') bad.outcomes[0].report.units = null;
  if (part === 'missing pilot state')
    delete bad.outcomes[0].unitDeltas[0].pilotState;
  const result = bad.outcomes[0];
  if (part === 'missing component damage')
    delete result.unitDeltas[0].destroyedComponents;
  if (part === 'null location damage')
    result.unitDeltas[0].destroyedLocations = null;
  if (part === 'invalid kill count') result.report.units[0].kills = {};
  if (part === 'no deltas') result.unitDeltas = [];
  if (part === 'missing player delta') result.unitDeltas.shift();
  if (part === 'wrong side') result.unitDeltas[0].side = GameSide.Opponent;
  if (part === 'duplicate player delta')
    result.unitDeltas.push(result.unitDeltas[0]);
  if (part === 'damaged second result') {
    const waiting = JSON.parse(JSON.stringify(wounded('waiting')));
    waiting.unitDeltas[0].destroyedLocations = null;
    bad.record.body.pendingBattleOutcomes = [waiting];
  }
  if (part === 'incomplete launch manifest') {
    delete result.unitManifest;
    bad.record.body.battleUnitManifests = {
      [result.matchId]: {
        units: {},
        complete: true,
        recordedOn: bad.record.body.currentDate,
      },
    };
  }
  if (part === 'legacy result') {
    delete result.appliedOn;
    delete result.unitManifest;
    result.report.units = [];
  }
  if (part === 'wrong match') bad.outcomes[0].matchId = 'other';
  if (part === 'null pilot receipt') bad.pilots = [null];
  if (part === 'malformed pilot total')
    bad.pilots[0].pilot.total_xp_earned = {};
  if (part === 'wrong report') bad.outcomes[0].report.matchId = 'other';
  if (part === 'unrelated result')
    bad.outcomes[0].matchId = bad.outcomes[0].report.matchId = 'other';
  if (part === 'null force') bad.record.body.forces[0][1] = null;
  if (part === 'null standing') bad.record.body.factionStandings.FS = null;
  if (part === 'originDeviceId') delete bad.record.originDeviceId;
  if (part === 'factionId') delete bad.record.body.factionId;
  if (part === 'roster missions')
    bad.record.body.rosterProjection.missions = null;
  if (part === 'missing pilots') delete bad.record.body.rosterProjection.pilots;
  if (part === 'deployed units')
    bad.record.body.rosterProjection.missions = [{ deployedUnitIds: null }];
  if (part === 'design tables') bad.designs = {};
  if (part === 'different design') {
    const unit = bad.record.body.rosterProjection.units[0];
    unit.unitRef = 'locust-lct-1m';
    unit.unitName = 'Locust LCT-1M';
  }
  if (part === 'missing design envelope') delete bad.designs;
  if (part === 'missing design row')
    bad.designs.campaign_unit_construction = [null];
  if (part === 'design') bad.designs.campaign_unit_construction[0].data = '{}';
  if (part === 'authority') bad.record.authority.role = 'unknown';
  if (part === 'id') bad.record.body.id = 'different';
  if (part === 'forces') bad.record.body.forces = [null];
  if (part === 'schema') bad.record.schemaVersion = 99;
  if (part === 'version') bad.record.version = 47;
  if (part === 'outcome') bad.outcomes = [null];
  if (part === 'pilot') bad.record.body.rosterProjection.pilots = [null];
  if (part === 'standings') bad.record.body.factionStandings = null;
  if (part === 'roster') bad.record.body.rosterProjection.campaignId = 'other';
  db()
    .prepare('update campaign_battle_saves set save=? where version=2')
    .run(gzipSync(JSON.stringify(bad)));
}
it.each([
  { coop: false, damage: 'index' },
  { coop: false, damage: 'missing pilot state' },
  { coop: false, damage: 'pilot' },
  { coop: true, damage: 'index' },
  { coop: false, damage: 'unrelated result' },
  { coop: false, damage: 'torn save' },
])(
  'closes only the excluded battle after damage to the save ($damage, co-op $coop)',
  async ({ coop, damage }) => {
    await put({
      ...first().body,
      ...(coop && {
        coopSession: { mode: 'host' as const, matchId: 'session' },
      }),
    });
    // In co-op the pilot died in the first battle. Only the receipt can
    // corroborate the second result.
    await count(coop ? lostBattle('battle-1') : wounded('battle-1'));
    const later = wounded('battle-2');
    await count(later);
    const receipts = () =>
      db()
        .prepare(
          'SELECT * FROM campaign_combat_outcome_inbox WHERE campaign_id=?',
        )
        .all(ID);
    expect(receipts()).toHaveLength(coop ? 2 : 0);
    cutOff();
    if (damage === 'pilot' || damage === 'missing pilot state')
      damageNewest(damage);
    if (damage === 'unrelated result') damageNewest(damage);
    else
      db()
        .prepare(
          'UPDATE campaign_battle_saves SET battle_ids=?, save=coalesce(?, save) WHERE campaign_id=? AND version=2',
        )
        .run(
          JSON.stringify([damage === 'torn save' ? later.matchId : 'phantom']),
          damage === 'torn save' ? Buffer.from('torn') : null,
          ID,
        );
    const evidence = () => [stored(), receipts(), history(), xpRows()];
    const original = evidence();
    const preview = (await look())!.save!;
    expect(preview).toMatchObject({
      source: 'battle',
      version: 1,
      lost: { battleIds: ['battle-2'], recountedBattleIds: ['battle-1'] },
    });
    const copy = await repair();
    expect(copy.body.battleCorrections?.at(-1)?.lost.battleIds).toEqual([
      'battle-2',
    ]);
    expect(copy.body.processedBattleIds).toEqual(['battle-2']);
    await count(copy.body.pendingBattleOutcomes![0]!, copy.campaignId);
    const late = planSavedBattle(
      record(copy.campaignId),
      later,
      [vaultPilot()],
      copy.savedAt,
    );
    expect(late.plan.summary.skippedDuplicate).toBe(true);
    expect(evidence()).toEqual(original);
  },
);

it('withholds a torn save whose lone index conflicts with recorded battles', async () => {
  await put(first().body);
  await count(wounded('battle-1'));
  await count(wounded('battle-2'));
  cutOff();
  db()
    .prepare(
      "UPDATE campaign_battle_saves SET save=X'00', battle_ids=json_array('phantom') WHERE version=2",
    )
    .run();
  const original = [stored(), history(), xpRows()];
  expect((await look())?.save).toBeNull();
  expect(
    (await call(repairHandler, 'POST', { source: 'battle', version: 1 }))
      .status,
  ).toBe(404);
  expect([stored(), history(), xpRows()]).toEqual(original);
});

it.each(['unrelated result', 'no index or payload'])(
  'refuses repair when no record identifies the excluded battle (%s)',
  async (damage) => {
    await play();
    cutOff();
    if (damage === 'unrelated result') damageNewest(damage);
    else
      db()
        .prepare(
          "UPDATE campaign_battle_saves SET save=X'00', battle_ids='[]' WHERE version=2",
        )
        .run();
    const original = stored();
    expect((await look())?.save).toBeNull();
    expect(
      (await call(repairHandler, 'POST', { source: 'battle', version: 1 }))
        .status,
    ).toBe(404);
    expect(stored()).toEqual(original);
  },
);

it.each([
  'authority',
  'id',
  'forces',
  'schema',
  'version',
  'outcome',
  'roster',
  'pilot',
  'standings',
  'originDeviceId',
  'factionId',
  'roster missions',
  'missing pilots',
  'invalid start date',
  'invalid transaction date',
  'invalid roster XP',
  'null report units',
  'missing pilot state',
  'wrong match',
  'wrong report',
  'null pilot receipt',
  'malformed pilot total',
  'null force',
  'null standing',
  'deployed units',
] as const)('skips a parseable but invalid battle save (%s)', async (part) => {
  await play();
  cutOff();
  damageNewest(part);
  expect((await look())?.save?.version).toBe(1);
  const a = await repair();
  expect((await repair()).campaignId).toBe(a.campaignId);
  expect(a.body.rosterProjection?.campaignId).toBe(a.campaignId);
  expect(a.body.pendingBattleOutcomes?.[0]?.matchId).toBe('battle-1');
  await count(a.body.pendingBattleOutcomes![0]!, a.campaignId);
});
it.each([
  'missing component damage',
  'null location damage',
  'invalid kill count',
  'no deltas',
  'missing player delta',
  'wrong side',
  'duplicate player delta',
  'damaged second result',
  'incomplete launch manifest',
  'legacy result',
] as const)(
  'chooses a save that can finish recount and save again (%s)',
  async (part) => {
    await put(first().body);
    await count(wounded('battle-1'));
    await count(wounded('battle-2'));
    cutOff();
    damageNewest(part);
    const original = [stored(), xpRows(), history()];
    const before = vaultPilot();
    const version = part === 'legacy result' ? 2 : 1;
    expect((await look())?.save?.version).toBe(version);
    expect(vaultPilot()).toEqual(before);
    const copy = await repair();
    expect(
      copy.body.pendingBattleOutcomes?.map(({ matchId }) => matchId),
    ).toEqual([`battle-${version}`]);
    expect(vaultPilot().career?.xp).toBe(version - 1);
    await count(copy.body.pendingBattleOutcomes![0]!, copy.campaignId);
    expect(vaultPilot().career?.xp).toBe(version);
    expect([stored(), xpRows(), history()]).toEqual(original);
    await count(wounded('fresh'), copy.campaignId);
    expect(vaultPilot().career?.xp).toBe(version + 1);
  },
);

it('keeps a usable battle save from before the roster projection', async () => {
  const body = { ...first().body, rosterProjection: undefined };
  await put(body);
  const outcome = wounded('old-battle');
  await put({
    ...body,
    processedBattleIds: [outcome.matchId],
    recentlyAppliedOutcomes: [outcome],
  });
  cutOff();
  const copy = await repair();
  expect(copy.body.rosterProjection).toBeUndefined();
  expect(copy.body.pendingBattleOutcomes?.[0]?.matchId).toBe('old-battle');
  const settled = planSavedBattle(
    copy,
    copy.body.pendingBattleOutcomes![0]!,
    [],
    copy.savedAt,
  );
  await put(settled.body, copy.campaignId);
  expect(record(copy.campaignId).body.processedBattleIds).toEqual([
    'old-battle',
  ]);
});

it('does not restore or select a backup with an incomplete waiting battle', async () => {
  await put(first().body);
  const earlier = campaignSaveNow(db(), ID)!;
  writeCampaignBackup(db(), { ...earlier, madeAt: '2026-12-25T10:00:00.000Z' });
  await count(wounded('battle-1'));
  const latest = campaignSaveNow(db(), ID)!;
  const pending = { ...wounded('waiting'), unitDeltas: [] };
  writeCampaignBackup(db(), {
    ...latest,
    record: {
      ...latest.record,
      body: { ...latest.record.body, pendingBattleOutcomes: [pending] },
    },
    madeAt: '2026-12-25T11:00:00.000Z',
  });
  const before = [stored(), xpRows(), vaultPilot()];
  const response = await call(sharedHandler, 'POST', {
    action: 'restore',
    baseVersion: record().version,
  });
  expect(response.status).toBe(422);
  expect([stored(), xpRows(), vaultPilot()]).toEqual(before);
  cutOff();
  expect((await look())?.save?.version).toBe(1);
});

it('tries an older save when the damaged history also leaves an uncountable result', async () => {
  await put(first().body);
  await count(wounded('battle-1'));
  await put({
    ...record().body,
    pendingBattleOutcomes: [{ ...wounded('waiting'), unitDeltas: [] }],
  });
  changeStep('event_digest = ?', 2, '0'.repeat(64));
  expect((await look())?.save).toMatchObject({ source: 'battle', version: 1 });
  const copy = await repair();
  await count(copy.body.pendingBattleOutcomes![0]!, copy.campaignId);
  expect(vaultPilot().career?.xp).toBe(1);
});

it('repair atomic on forced journal failure', async () => {
  await play();
  cutOff();
  const before = [stored(), xpRows(), history()];
  db().exec(
    "CREATE TRIGGER fail_append BEFORE INSERT ON event_journal_events BEGIN SELECT RAISE(ABORT,'simulate full disk'); END;",
  );
  expect(
    (await call(repairHandler, 'POST', { source: 'battle', version: 2 }))
      .status,
  ).toBe(500);
  expect([stored(), xpRows(), history()]).toEqual(before);
  expect(db().prepare('select count(*) from campaigns').pluck().get()).toBe(1);
});

it('commits a shared pilot reversal only with the successful repair', async () => {
  await put(first().body);
  await count(wounded('battle-1'));
  cutOff();
  const reversals = () =>
    db()
      .prepare(
        "SELECT payload_json FROM event_journal_events WHERE stream_id=? AND event_type='PilotExperienceReversed'",
      )
      .pluck()
      .all(pilotId);
  const before = [stored(), xpRows(), vaultPilot()];
  const { source, version } = (await look())!.save!;
  expect(reversals()).toEqual([]);
  db().exec(`CREATE TRIGGER fail_reversal BEFORE INSERT ON event_journal_events
    WHEN NEW.event_type='PilotExperienceReversed'
    BEGIN SELECT RAISE(ABORT,'simulate full disk'); END;`);
  expect((await call(repairHandler, 'POST', { source, version })).status).toBe(
    500,
  );
  expect([stored(), xpRows(), vaultPilot()]).toEqual(before);
  expect(reversals()).toEqual([]);
  expect(db().prepare('SELECT count(*) FROM campaigns').pluck().get()).toBe(1);
  db().exec('DROP TRIGGER fail_reversal');
  const copy = await repair();
  expect(reversals()).toEqual([
    JSON.stringify({ ranges: [{ from: 0, to: 1 }] }),
  ]);
  await count(copy.body.pendingBattleOutcomes![0]!, copy.campaignId);
  expect(vaultPilot().career?.xp).toBe(1);
  expect(reversals()).toHaveLength(1);
});

it('cut off newer schema_version column refuses repair', async () => {
  await play();
  cutOff();
  db().prepare('update campaigns set schema_version=99 where id=?').run(ID);
  const info = await look();
  const res = await call(repairHandler, 'POST', {
    source: 'battle',
    version: 2,
  });
  expect([info?.damage, info?.save?.source, res.status]).toEqual([
    'newer',
    undefined,
    404,
  ]);
});
it.each(['newer', 'damaged log'] as const)(
  'blocks backup restore on a campaign with a %s',
  async (damage) => {
    await put(first().body);
    writeCampaignBackup(db(), {
      ...campaignSaveNow(db(), ID)!,
      madeAt: '2026-12-25T10:00:00.000Z',
    });
    await count(lostBattle('battle-1'));
    await count(lostBattle('battle-2'));
    if (damage === 'newer')
      db()
        .prepare(
          "UPDATE campaigns SET schema_version=99,payload=json_set(payload,'$.schemaVersion',99,'$.body.newdata',123) where id=?",
        )
        .run(ID);
    else changeStep('event_digest = ?', 2, '0'.repeat(64));
    const before = stored();
    const res = await call(sharedHandler, 'POST', {
      action: 'restore',
      baseVersion: record().version,
    });
    expect(res.status).toBe(409);
    expect(stored()).toEqual(before);
  },
);

it('body with missing finances can be reached from list', async () => {
  await play();
  const good = first();
  const healthy = 'healthy';
  expect(
    (
      await call(
        idHandler,
        'PUT',
        {
          baseVersion: 0,
          envelope: {
            ...good,
            campaignId: healthy,
            body: { ...good.body, id: healthy, rosterProjection: undefined },
          },
        },
        healthy,
      )
    ).status,
  ).toBe(200);
  db()
    .prepare(
      "update campaigns set payload=json_remove(payload,'$.body.finances') where id=?",
    )
    .run(ID);
  expect((await look())?.damage).toBe('record');
  expect(listCampaignSummaries()).toMatchObject({
    omitted: [{ id: ID }],
    summaries: [{ id: healthy }],
  });
});

it('unloadable forces are damaged', async () => {
  await play();
  const before = record();
  const bad = JSON.parse(JSON.stringify(before));
  bad.body.forces = [null];
  db()
    .prepare('update campaigns set payload=? where id=?')
    .run(JSON.stringify(bad), ID);
  expect(() => deserializeCampaignBody(bad.body)).toThrow();
  expect([
    (await look())?.damage,
    (await call(idHandler, 'GET')).status,
  ]).toEqual(['record', 500]);
});
it.each([
  ['digest', 999, false],
  ['payload', 0, true],
] as const)(
  'reports the actual salvage after damage to the final %s',
  async (part, expected, incomplete) => {
    await play();
    const journalState = {
      ...readCampaignJournalState(db(), ID),
      salvagePool: 999,
    };
    const command = campaignSnapshotCommand({
      envelope: record(),
      purpose: 'checkpoint',
      sequence: 4,
      occurredAt: '2026-12-25T10:00:00.000Z',
      journalState,
    });
    if (command.kind !== 'ready') throw Error(command.kind);
    await new SQLiteEventJournal<ICampaignJournalEnvelope>(
      db(),
      () => '2026-12-25T10:00:00.000Z',
    ).append(toJournalBatch(command));
    expect(readCampaignJournalState(db(), ID).salvagePool).toBe(999);
    if (part === 'digest') changeStep('event_digest = ?', 5, '0'.repeat(64));
    else
      changeStep(
        'payload_json = replace(payload_json, ?, ?)',
        5,
        '"salvagePool":999',
        '"salvagePool":888',
      );
    const before = stored();
    const info = await look();
    const repaired = await repair();
    const actual = readCampaignJournalState(
      db(),
      repaired.campaignId,
    ).salvagePool;
    expect(stored()).toEqual(before);
    expect(actual).toBe(expected);
    expect(info?.save).toMatchObject({
      source: 'record',
      lost: { journalIncomplete: incomplete, salvagePool: actual },
    });
  },
);
function wounded(matchId: string, crew = pilotId) {
  const outcome = lostBattle(matchId, crew);
  return {
    ...outcome,
    unitDeltas: outcome.unitDeltas.map((delta) =>
      delta.side === GameSide.Player
        ? {
            ...delta,
            pilotState: {
              conscious: true,
              wounds: 1,
              killed: false,
              finalStatus: PilotFinalStatus.Wounded,
            },
          }
        : delta,
    ),
  };
}
it('late original roster credit cannot double new credit', async () => {
  await put(first().body);
  await count(wounded('battle-1'));
  const once = vaultPilot().career!.xp;
  expect(once).toBeGreaterThan(0);
  const sent = campaignPilotRecords(
    ID,
    record().body.rosterProjection!.pilots as never,
  );
  cutOff();
  const repaired = await repair();
  expect(
    (await call(rosterHandler, 'POST', { ...sent, corrections: 0 })).status,
  ).toBe(409);
  await count(repaired.body.pendingBattleOutcomes![0]!, repaired.campaignId);
  expect(vaultPilot().career!.xp).toBe(once);
  const repairedRoster = campaignPilotRecords(
    repaired.campaignId,
    record(repaired.campaignId).body.rosterProjection!.pilots as never,
  );
  expect(
    (await call(rosterHandler, 'POST', { ...repairedRoster, corrections: 1 }))
      .status,
  ).toBe(200);
  const posted = await call(rosterHandler, 'POST', { ...sent, corrections: 0 });
  expect([posted.status, vaultPilot().career!.xp]).toEqual([409, once]);
  expect((await call(rosterHandler, 'POST', sent)).status).toBe(409);
  expect(vaultPilot().career!.xp).toBe(once);
});

it.each([
  { prior: 0, train: 'never', outside: 0 },
  { prior: 200, train: 'before', outside: 0 },
  { prior: 200, train: 'before', outside: 7 },
  { prior: 199, train: 'after', outside: 7 },
  { prior: 200, train: 'never', outside: 7 },
  { prior: 200, train: 'before', outside: 1, legacy: true },
])(
  'pilot hired after fallback save gets no lost battle on new campaign (training $train, outside $outside)',
  async ({ prior, train, outside, legacy }) => {
    await put(first().body);
    await count(lostBattle('battle-1'));
    const hired = getPilotService().createPilot({
      identity: { name: 'Joanna' },
      type: PilotType.Persistent,
      skills: { gunnery: 4, piloting: 5 },
    }).id!;
    if (prior) getPilotRepository().addXp(hired, prior);
    const purchase = async () => {
      expect(
        (await call(trainHandler, 'POST', { purchaseId: 'hire-skill' }, hired))
          .status,
      ).toBe(200);
    };
    if (train === 'before') await purchase();
    const { body } = record();
    const roster = body.rosterProjection!;
    await put({
      ...body,
      rosterProjection: {
        ...roster,
        units: roster.units.map((u) => ({ ...u, pilotId: hired })),
        pilots: [
          ...roster.pilots,
          {
            ...first().body.rosterProjection!.pilots[0]!,
            pilotId: hired,
            pilotName: 'Joanna',
          },
        ],
      },
    });
    await count(wounded('battle-2', hired));
    expect(getPilotRepository().getById(hired)?.career?.totalXpEarned).toBe(
      prior + 1,
    );
    if (train === 'after') await purchase();
    if (outside)
      applyCampaignPilotRecords(db(), {
        campaignId: 'outside',
        pilots: [{ pilotId: hired, earned: outside, unspent: outside }],
      });
    db()
      .prepare("update campaign_battle_saves set save=X'00' where version=3")
      .run();
    if (legacy)
      db()
        .prepare(
          "UPDATE campaign_authority_migration SET payload=json_remove(payload,'$.pilotXpPayments') WHERE campaign_id=?",
        )
        .run(ID);
    cutOff();
    const before = [stored(), getPilotRepository().getById(hired)];
    if (legacy) {
      expect(await look()).toMatchObject({
        save: null,
        detail: expect.stringMatching(
          /host computer.*pilot.*experience.*battle.*repair.*safely/i,
        ),
      });
      expect(
        (await call(repairHandler, 'POST', { source: 'battle', version: 1 }))
          .status,
      ).toBe(404);
      expect([stored(), getPilotRepository().getById(hired)]).toEqual(before);
      return;
    }
    const info = await look();
    expect(info?.save?.lost.battleIds).toEqual(['battle-2']);
    const a = await repair();
    expect(a.body.rosterProjection!.pilots.map((p) => p.pilotId)).not.toContain(
      hired,
    );
    const pilot = getPilotRepository().getById(hired)!;
    expect(pilot.battleRecords).toMatchObject([
      { campaignId: ID, matchId: 'battle-2' },
    ]);
    expect(stored()).toEqual(before[0]);
    const trained = train !== 'never';
    expect(pilot.skills.gunnery).toBe(trained ? 3 : 4);
    expect(pilot.career).toMatchObject({
      xp: (trained ? 0 : prior) + outside,
      totalXpEarned: (trained ? 200 : prior) + outside,
    });
  },
);

it.each([
  'design',
  'missing design row',
  'design tables',
  'missing design envelope',
] as const)(
  'recovers the original assignment despite damaged save data (%s)',
  async (part) => {
    await play();
    cutOff();
    damageNewest(part);
    const before = readCampaignUnitConstruction(db(), ID, 'unit-a')!;
    expect(before).not.toBeNull();
    const info = await look();
    const a = await repair();
    const after = readCampaignUnitConstruction(db(), a.campaignId, 'unit-a');
    expect(info?.save).toMatchObject({
      version: 2,
      lost: { units: [], designs: [] },
    });

    expect(after?.data).toEqual(before.data);
  },
);

it('pilot records left on source', async () => {
  await put(first().body);
  await count(wounded('b'));
  const old = history();
  changeStep('event_digest = ?', 2, '0'.repeat(64));
  await repair();
  expect(history()).toEqual(old);
});

it('keeps source history and credits on a fallback, even after a second recount', async () => {
  await put(first().body);
  await count(wounded('battle-1'));
  const once = vaultPilot().career!;
  cutOff();
  const before = [stored(), xpRows(), history()];
  for (let attempt = 0; attempt < 2; attempt++) {
    const a = await repair();
    expect([stored(), xpRows(), history()]).toEqual(before);
    await count(a.body.pendingBattleOutcomes![0]!, a.campaignId);
    expect(vaultPilot().career).toEqual(once);
    expect(history()).toEqual([['battle-1', ID]]);
    expect(
      (await call(idHandler, 'DELETE', undefined, a.campaignId)).status,
    ).toBe(204);
  }
});

it('does not credit a late page after its repaired campaign was deleted', async () => {
  await put(first().body);
  await count(wounded('battle-1'));
  cutOff();
  const a = await repair();
  const old = campaignPilotRecords(
    a.campaignId,
    a.body.rosterProjection!.pilots as never,
  );
  await call(idHandler, 'DELETE', undefined, a.campaignId);
  expect(
    (await call(rosterHandler, 'POST', { ...old, corrections: 1 })).status,
  ).toBe(409);
});

it('skips a newer broken backup as well as a broken battle save', async () => {
  await put(first().body);
  const ok = campaignSaveNow(db(), ID)!;
  writeCampaignBackup(db(), { ...ok, madeAt: '2026-12-25T10:00:00.000Z' });
  writeCampaignBackup(db(), {
    ...ok,
    record: {
      ...ok.record,
      body: { ...ok.record.body, forces: [null] as never },
    },
    madeAt: '2026-12-25T11:00:00.000Z',
  });
  cutOff();
  expect((await look())?.save?.savedAt).toBe('2026-12-25T10:00:00.000Z');
});
it.each(['history', 'schema'] as const)(
  'blocks co-op and roster writes on damaged %s',
  async (kind) => {
    await play();
    const sent = campaignPilotRecords(
      ID,
      record().body.rosterProjection!.pilots as never,
    );
    if (kind === 'history') changeStep('event_digest = ?', 2, '0'.repeat(64));
    else
      db().prepare('update campaigns set schema_version=99 where id=?').run(ID);
    expect(writableCoopRecord(ID)).toBeNull();
    expect((await call(rosterHandler, 'POST', sent)).status).toBe(409);
  },
);
it('warns about a design that neither copy can supply', async () => {
  await play();
  cutOff();
  damageNewest('design');
  db()
    .prepare('DELETE FROM campaign_unit_construction WHERE campaign_id=?')
    .run(ID);
  expect((await look())?.save?.lost).toMatchObject({
    designs: ['Locust LCT-1V'],
  });
});

it('repair detects an unreadable mission list', async () => {
  await play();
  const before = record();
  const bad = JSON.parse(JSON.stringify(before));
  bad.body.missions = [null];
  expect(() => deserializeCampaignBody(bad.body)).toThrow();
  db()
    .prepare('update campaigns set payload=? where id=?')
    .run(JSON.stringify(bad), ID);
  expect([(await look())?.damage, (await saveOver(before)).status]).toEqual([
    'record',
    409,
  ]);
});

it('repair refuses a concurrent live entry', async () => {
  await play();
  cutOff();
  mockMatches.mockImplementation(async () => {
    mockLive.mockReturnValue({ matchId: 'm' });
    return [{ matchId: 'm', coopCampaign: { campaignId: ID } }];
  });
  const res = await call(repairHandler, 'POST', {
    source: 'battle',
    version: 2,
  });
  expect([res.status, mockEnd.mock.calls.length]).toEqual([409, 0]);
});

it('refuses an import from a newer version before publishing a log', async () => {
  const envelope = { ...first(), schemaVersion: 99 };
  expect((await call(adoptHandler, 'POST', { envelope })).status).toBe(409);
  expect(readCampaign(ID).kind).toBe('not_found');
  expect(
    db().prepare('SELECT count(*) FROM event_journal_events').pluck().get(),
  ).toBe(0);
});

it('does not replace a newer imported replica', async () => {
  const replica = {
    ...first(),
    authority: {
      role: 'replica',
      sourceInstanceId: 'another-host',
      grantId: 'grant-1',
      scopes: ['campaign'],
    },
  } as SerializedCampaign;
  expect(storeRedeemedReplica(replica).kind).toBe('ok');
  db().prepare('UPDATE campaigns SET schema_version=99 WHERE id=?').run(ID);
  const before = stored();
  expect(storeRedeemedReplica(replica).kind).toBe('refused');
  expect(stored()).toEqual(before);
});

it('leaves the XP of another campaign alone through two repairs and recounts', async () => {
  await put(first().body);
  await count(wounded('battle-1'));
  const base = vaultPilot().career!.xp;
  applyCampaignPilotRecords(db(), {
    campaignId: 'other',
    pilots: [{ pilotId, earned: 7, unspent: 7 }],
  });
  cutOff();
  const one = await repair();
  await count(one.body.pendingBattleOutcomes![0]!, one.campaignId);
  expect(vaultPilot().career!.xp).toBe(base + 7);
  // A different battle earned after the recount must never pay for the next one.
  await count(wounded('new'), one.campaignId);
  const both = vaultPilot().career!.xp;
  expect(both).toBeGreaterThan(base + 7);
  await call(idHandler, 'DELETE', undefined, one.campaignId);
  const two = await repair();
  await count(two.body.pendingBattleOutcomes![0]!, two.campaignId);
  expect(vaultPilot().career!.xp).toBe(both);
  await count(wounded('another'), two.campaignId);
  expect(vaultPilot().career!.xp).toBeGreaterThan(both);
});

it('recognises a repair from its journal even if the copy lost its correction list', async () => {
  await play();
  cutOff();
  const one = await repair();
  db()
    .prepare(
      "UPDATE campaigns SET payload=json_remove(payload,'$.body.battleCorrections') WHERE id=?",
    )
    .run(one.campaignId);
  expect((await look())?.repaired?.campaignId).toBe(one.campaignId);
  expect((await repair()).campaignId).toBe(one.campaignId);
});

it.each([
  'roster.pilots',
  'roster.units',
  'roster.id',
  'wrongId',
  'name',
  'standings',
])('row damaged %s', async (kind) => {
  await play();
  const original = record();
  const bad = JSON.parse(JSON.stringify(original));
  if (kind === 'roster.pilots') delete bad.body.rosterProjection.pilots;
  if (kind === 'roster.units') bad.body.rosterProjection.units = null;
  if (kind === 'roster.id') bad.body.rosterProjection.campaignId = 'different';
  if (kind === 'wrongId') bad.body.id = 'another';
  if (kind === 'name') bad.body.name = { invalid: 1 };
  if (kind === 'standings') bad.body.factionStandings = null;
  db()
    .prepare('update campaigns set payload=? where id=?')
    .run(JSON.stringify(bad), ID);
  const info = await look();
  const list = listCampaignSummaries();
  const get = await call(idHandler, 'GET');
  const putRes = await saveOver(original);
  expect([
    info?.damage,
    list.omitted.length,
    get.status,
    putRes.status,
  ]).toEqual(['record', 1, 500, 409]);
});
it('blocks intact step v2 of a v1-only event type with truncated row', async () => {
  await play();
  const command = campaignSnapshotCommand({
    envelope: record(),
    purpose: 'checkpoint',
    sequence: 4,
    occurredAt: '2026-12-25T10:00:00.000Z',
  });
  if (command.kind !== 'ready') throw Error(command.kind);
  const batch = toJournalBatch({
    ...command,
    events: command.events.map((event) => ({
      ...event,
      type: 'FundsChanged' as const,
      payload: { balance: 123, delta: 2, reason: 'test' },
    })),
  });

  const receipt = await new SQLiteEventJournal<ICampaignJournalEnvelope>(
    db(),
    () => '2026-12-25T10:00:00.000Z',
  ).append({
    ...batch,
    events: batch.events.map((event) => ({ ...event, eventVersion: 2 })),
  });
  expect(receipt.kind).toBe('committed');
  expect(
    db()
      .prepare(
        'select event_type,event_version from event_journal_events where stream_id=? order by stream_revision desc limit 1',
      )
      .get(ID),
  ).toEqual({ event_type: 'FundsChanged', event_version: 2 });
  cutOff();
  const info = await look();
  const a = await call(repairHandler, 'POST', { source: 'battle', version: 2 });
  expect([info?.damage, info?.save?.source, a.status]).toEqual([
    'newer',
    undefined,
    404,
  ]);
});
it('refuses to use an unrelated payload from the right row if its log is broken', async () => {
  await play();
  const wrong = JSON.parse(JSON.stringify(record()));
  wrong.campaignId =
    wrong.body.id =
    wrong.body.rosterProjection.campaignId =
      'other';
  db()
    .prepare('update campaigns set payload=? where id=?')
    .run(JSON.stringify(wrong), ID);
  changeStep('event_digest = ?', 2, '0'.repeat(64));
  const info = await look();
  const a = await repair();
  const b = await repair();
  expect(info).toMatchObject({ damage: 'record', save: { source: 'battle' } });
  expect(a.body.battleCorrections?.at(-1)).toMatchObject({
    repairOf: { campaignId: ID },
  });
  expect(a.campaignId).toBe(b.campaignId);
});

it.each(['history', 'cutoff', 'newer'])(
  'stale pilot career after %s',
  async (kind) => {
    await put(first().body);
    await count(wounded('battle-1'));
    const before = vaultPilot();
    if (kind === 'history') changeStep('event_digest = ?', 2, '0'.repeat(64));
    if (kind === 'cutoff') cutOff();
    if (kind === 'newer')
      db().prepare('update campaigns set schema_version=99 where id=?').run(ID);
    const res = await call(
      pilotHandler,
      'PUT',
      {
        campaign: { campaignId: ID, corrections: 0 },
        career: { ...before.career, xp: 100 },
        battleRecords: [],
      },
      pilotId,
    );
    expect([
      res.status,
      vaultPilot().career,
      vaultPilot().battleRecords,
    ]).toEqual([409, before.career, before.battleRecords]);
  },
);
it('recount of a spent award does not make it spendable again', async () => {
  await put(first().body);
  await count(wounded('battle-1'));
  const earned = vaultPilot().career!.xp;
  expect(earned).toBeGreaterThan(0);
  expect(getPilotRepository().spendXp(pilotId, earned).success).toBe(true);
  const before = vaultPilot().career;
  expect(before!.xp).toBe(0);
  cutOff();
  const a = await repair();
  await count(a.body.pendingBattleOutcomes![0]!, a.campaignId);
  expect(vaultPilot().career).toEqual(before);
});
it('does not count spent XP from a lost battle against the next new battle', async () => {
  await put(first().body);
  await count(wounded('battle-1'));
  const award = vaultPilot().career!.xp;
  expect(award).toBeGreaterThan(0);
  await count(wounded('battle-2'));
  const earned = vaultPilot().career!.xp;
  expect(earned).toBeGreaterThan(award);
  expect(getPilotRepository().spendXp(pilotId, earned).success).toBe(true);
  cutOff();
  damageNewest('authority');
  const a = await repair();
  await count(a.body.pendingBattleOutcomes![0]!, a.campaignId);
  expect(vaultPilot().career!.xp).toBe(0);
  await count(wounded('fresh'), a.campaignId);
  expect(vaultPilot().career!.xp).toBe(award);
});

it.each([
  { lost: true, rosterFirst: false },
  { lost: false, rosterFirst: false },
  { lost: true, rosterFirst: true },
])(
  'keeps XP earned elsewhere after training (lost save $lost, roster sent first $rosterFirst)',
  async ({ lost, rosterFirst }) => {
    await put(first().body);
    const { cost } = getPilotService().canImproveGunnery(vaultPilot());
    if (cost === null) throw new Error('No gunnery improvement available');
    getPilotRepository().addXp(pilotId, cost - 2);
    if (rosterFirst)
      applyCampaignPilotRecords(db(), {
        campaignId: ID,
        pilots: [{ pilotId, earned: 1, unspent: 1 }],
      });
    await count(wounded('battle-1'));
    await count(wounded('battle-2'));
    expect(vaultPilot().career!.xp).toBe(cost);
    expect(
      (await call(trainHandler, 'POST', { purchaseId: 'train-vault' }, pilotId))
        .status,
    ).toBe(200);
    expect(vaultPilot().career!.xp).toBe(0);
    applyCampaignPilotRecords(db(), {
      campaignId: 'other',
      pilots: [{ pilotId, earned: 7, unspent: 7 }],
    });
    cutOff();
    if (lost) damageNewest('authority');
    const before = stored();
    const copy = await repair();
    expect(vaultPilot().career!.xp).toBe(7);
    await count(copy.body.pendingBattleOutcomes![0]!, copy.campaignId);
    expect(vaultPilot().career!.xp).toBe(7);
    await count(wounded('fresh'), copy.campaignId);
    expect(stored()).toEqual(before);
    expect(vaultPilot().career).toMatchObject({
      xp: 8,
      totalXpEarned: cost + 8,
    });
    expect(vaultPilot().skills.gunnery).toBe(3);
  },
);

it.each([
  { paid: false, index: true },
  { paid: true, index: true },
  { paid: true, index: false },
])(
  'counts a backup’s previously credited waiting battle once (paid $paid, indexed $index)',
  async ({ paid, index }) => {
    const pending = wounded('paid-battle');
    const { cost } = getPilotService().canImproveGunnery(vaultPilot());
    if (cost === null) throw new Error('No gunnery improvement available');
    getPilotRepository().addXp(pilotId, cost - 1);
    await put({ ...first().body, pendingBattleOutcomes: [pending] });
    writeCampaignBackup(db(), {
      ...campaignSaveNow(db(), ID)!,
      madeAt: '2026-12-25T10:00:00.000Z',
    });
    await count(pending);
    expect(vaultPilot().career?.xp).toBe(cost);
    if (paid) {
      expect(
        (
          await call(
            trainHandler,
            'POST',
            { purchaseId: 'train-vault' },
            pilotId,
          )
        ).status,
      ).toBe(200);
      expect(vaultPilot().skills.gunnery).toBe(3);
      expect(vaultPilot().career?.xp).toBe(0);
    }
    const { career, skills } = vaultPilot();
    cutOff();
    if (index)
      db()
        .prepare(
          "UPDATE campaign_battle_saves SET save=X'00' WHERE campaign_id=?",
        )
        .run(ID);
    else
      db()
        .prepare('DELETE FROM campaign_battle_saves WHERE campaign_id=?')
        .run(ID);
    const original = [stored(), xpRows(), history()];
    expect((await look())?.save?.source).toBe('backup');
    for (let attempt = 0; attempt < 2; attempt++) {
      const copy = await repair();
      const outcome = copy.body.pendingBattleOutcomes![0]!;
      expect(outcome.matchId).toBe(pending.matchId);
      await count(outcome, copy.campaignId);
      await count(outcome, copy.campaignId);
      expect([stored(), xpRows(), history()]).toEqual(original);
      expect(vaultPilot().skills).toEqual(skills);
      expect(vaultPilot().career).toEqual(career);
      expect(
        copy.body.battleCorrections?.at(-1)?.lost.recountedBattleIds,
      ).toEqual([pending.matchId]);
      if (!attempt)
        expect(
          (await call(idHandler, 'DELETE', undefined, copy.campaignId)).status,
        ).toBe(204);
      else {
        await count(wounded('fresh'), copy.campaignId);
        expect(vaultPilot().career?.xp).toBe(career!.xp + 1);
      }
    }
  },
);

it.each([
  { coop: true, earlier: false, waiting: false },
  { coop: true, earlier: true, waiting: false },
  { coop: true, earlier: true, waiting: true },
  { coop: false, earlier: true, waiting: false },
  { coop: false, earlier: true, waiting: true },
])(
  'closes results beyond the save retention window (co-op $coop, earlier $earlier, waiting $waiting)',
  async ({ coop, earlier, waiting }) => {
    await put({
      ...first().body,
      ...(coop && {
        coopSession: { mode: 'host' as const, matchId: 'session' },
      }),
    });
    if (earlier) await count(wounded('before-backup'));
    const battles = Array.from({ length: 11 }, (_, i) =>
      wounded('battle-' + (i + 1)),
    );
    const firstResult = battles[0]!;
    if (waiting)
      await put({ ...record().body, pendingBattleOutcomes: [firstResult] });
    writeCampaignBackup(db(), {
      ...campaignSaveNow(db(), ID)!,
      madeAt: '2026-12-25T10:00:00.000Z',
    });
    for (const battle of battles) await count(battle);
    cutOff();
    const receipts = () =>
      db()
        .prepare(
          'SELECT * FROM campaign_combat_outcome_inbox WHERE campaign_id=? ORDER BY last_stream_revision',
        )
        .all(ID);
    expect(receipts()).toHaveLength(
      coop ? battles.length + Number(earlier) : 0,
    );
    if (!coop) {
      const records = vaultPilot().battleRecords!;
      expect(records).toHaveLength(battles.length + Number(earlier));
      // The same pilot also fought elsewhere. That match must remain open.
      expect(
        getPilotRepository().update(pilotId, {
          battleRecords: [
            ...records,
            { ...records[0]!, campaignId: 'other', matchId: 'fresh' },
          ],
        }).success,
      ).toBe(true);
    }
    expect(
      db()
        .prepare(
          "UPDATE campaign_battle_saves SET save=X'00' WHERE campaign_id=?",
        )
        .run(ID).changes,
    ).toBe(10);
    const evidence = () => [stored(), xpRows(), history(), receipts()];
    const original = evidence();
    const preview = (await look())!.save!;
    expect(preview.source).toBe('backup');
    const copy = await repair();
    expect(evidence()).toEqual(original);
    const late = planSavedBattle(
      copy,
      firstResult,
      [vaultPilot()],
      copy.savedAt,
    );
    const before = vaultPilot().career!.xp;
    await count(firstResult, copy.campaignId);
    await count(firstResult, copy.campaignId);
    expect({
      lost: preview.lost.battleIds,
      recounted: preview.lost.recountedBattleIds,
      closed: copy.body.processedBattleIds?.includes(firstResult.matchId),
      skipped: late.plan.summary.skippedDuplicate,
      xpAtRepair: before,
      xpAfterRetry: vaultPilot().career!.xp,
    }).toEqual({
      lost: ids(battles.slice(Number(waiting))),
      recounted: waiting ? [firstResult.matchId] : [],
      closed: !waiting,
      skipped: !waiting,
      xpAtRepair: Number(earlier),
      xpAfterRetry: Number(earlier) + Number(waiting),
    });
    expect(evidence()).toEqual(original);
    await count(wounded('fresh'), copy.campaignId);
    expect(vaultPilot().career!.xp).toBe(Number(earlier) + Number(waiting) + 1);
  },
);

it.each([
  { missing: 8, torn: 0, recount: 11, nested: false },
  { missing: 11, torn: 0, recount: 10, nested: false },
  { missing: 10, torn: 11, recount: 9, nested: false },
  { missing: 11, torn: 10, recount: 9, nested: true },
])(
  'keeps an ordinary battle closed across a missing save (missing $missing, torn $torn, repaired copy $nested)',
  async ({ missing, torn, recount, nested }) => {
    const rounds = Array.from({ length: 11 }, (_, i) =>
      wounded('round-' + (i + 1)),
    );
    await put(first().body);
    await count(rounds[0]!);
    let id = ID;
    if (nested) {
      cutOff();
      const firstCopy = await repair();
      id = firstCopy.campaignId;
      await count(firstCopy.body.pendingBattleOutcomes![0]!, id);
    }
    for (const round of rounds.slice(1)) await count(round, id);
    expect(history()).toEqual(
      rounds.map(({ matchId }, i) => [matchId, i === 0 ? ID : id]),
    );
    const saves = () =>
      db()
        .prepare(
          'SELECT * FROM campaign_battle_saves WHERE campaign_id=? ORDER BY version',
        )
        .all(id);
    expect(saves()).toHaveLength(10);
    cutOff(id);
    expect(
      db()
        .prepare(
          'DELETE FROM campaign_battle_saves WHERE campaign_id=? AND version=?',
        )
        .run(id, missing).changes,
    ).toBe(1);
    if (torn)
      expect(
        db()
          .prepare(
            "UPDATE campaign_battle_saves SET save=X'00' WHERE campaign_id=? AND version=?",
          )
          .run(id, torn).changes,
      ).toBe(1);
    const evidence = () => [
      stored(),
      saves(),
      vaultPilot().battleRecords,
      xpRows(),
      db().prepare('SELECT * FROM campaigns WHERE id=?').get(id),
      db()
        .prepare('SELECT * FROM pilot_campaign_xp WHERE campaign_id=?')
        .all(id),
    ];
    const original = evidence();
    const excluded = ids(rounds.slice(recount));
    const waiting = rounds[recount - 1]!;
    const preview = (await look(id))!.save!;
    expect(preview).toMatchObject({
      source: 'battle',
      version: recount,
      lost: { battleIds: excluded, recountedBattleIds: [waiting.matchId] },
    });
    const copy = await repair(id);
    expect(copy.body.battleCorrections?.at(-1)?.lost.battleIds).toEqual(
      excluded,
    );
    expect(ids(copy.body.pendingBattleOutcomes)).toEqual([waiting.matchId]);
    expect(copy.body.processedBattleIds).toEqual(
      ids(rounds.filter((r) => r !== waiting)),
    );
    await count(copy.body.pendingBattleOutcomes![0]!, copy.campaignId);
    const late = rounds[missing - 1]!;
    const result = planSavedBattle(
      record(copy.campaignId),
      late,
      [vaultPilot()],
      copy.savedAt,
    );
    expect(result.plan.summary.skippedDuplicate).toBe(true);
    await count(late, copy.campaignId);
    expect(vaultPilot().career!.xp).toBe(recount);
    expect(evidence()).toEqual(original);
  },
);

it('keeps a paid roster receipt sent before a backup’s waiting battle was saved', async () => {
  const pending = wounded('roster-first');
  const { cost } = getPilotService().canImproveGunnery(vaultPilot());
  if (cost === null) throw new Error('No gunnery improvement available');
  getPilotRepository().addXp(pilotId, cost - 1);
  await put({ ...first().body, pendingBattleOutcomes: [pending] });
  writeCampaignBackup(db(), {
    ...campaignSaveNow(db(), ID)!,
    madeAt: '2026-12-25T10:00:00.000Z',
  });
  applyCampaignPilotRecords(db(), {
    campaignId: ID,
    pilots: [{ pilotId, earned: 1, unspent: 1 }],
  });
  expect(
    (await call(trainHandler, 'POST', { purchaseId: 'training' }, pilotId))
      .status,
  ).toBe(200);
  cutOff();
  const before = [stored(), xpRows(), vaultPilot().career];
  const copy = await repair();
  await count(pending, copy.campaignId);
  expect([stored(), xpRows(), vaultPilot().career]).toEqual(before);
  await count(wounded('fresh'), copy.campaignId);
  expect(vaultPilot().career?.xp).toBe(1);
});

it('a battle first counted on a backup repair keeps one credit after deleting the copy', async () => {
  const pending = wounded('not-counted-yet');
  await put({ ...first().body, pendingBattleOutcomes: [pending] });
  writeCampaignBackup(db(), {
    ...campaignSaveNow(db(), ID)!,
    madeAt: '2026-12-25T10:00:00.000Z',
  });
  cutOff();
  const original = [stored(), xpRows()];
  expect((await look())?.save?.lost.recountedBattleIds).toEqual([]);
  const one = await repair();
  await count(pending, one.campaignId);
  expect(vaultPilot().career?.xp).toBe(1);
  await count(wounded('another-on-first-copy'), one.campaignId);
  expect(vaultPilot().career?.xp).toBe(2);
  expect(
    (await call(idHandler, 'DELETE', undefined, one.campaignId)).status,
  ).toBe(204);
  const two = await repair();
  await count(pending, two.campaignId);
  expect(vaultPilot().career?.xp).toBe(2);
  await count(wounded('fresh'), two.campaignId);
  expect(vaultPilot().career?.xp).toBe(3);
  expect([stored(), xpRows()]).toEqual(original);
});

it('keeps the skill and its price after repair and recount', async () => {
  await put(first().body);
  const { cost } = getPilotService().canImproveGunnery(vaultPilot());
  expect(cost).toBeGreaterThan(1);
  if (cost === null) throw new Error('No gunnery improvement available');
  getPilotRepository().addXp(pilotId, cost - 1);
  await count(wounded('battle-1'));
  expect(vaultPilot().career!.xp).toEqual(cost);
  const paid = await call(
    trainHandler,
    'POST',
    { purchaseId: 'train-vault' },
    pilotId,
  );
  expect(paid.status).toBe(200);
  expect(vaultPilot().skills.gunnery).toBe(3);
  expect(vaultPilot().career!.xp).toEqual(0);
  cutOff();
  const a = await repair();
  await count(a.body.pendingBattleOutcomes![0]!, a.campaignId);
  expect({
    gunnery: vaultPilot().skills.gunnery,
    xp: vaultPilot().career!.xp,
    total: vaultPilot().career!.totalXpEarned,
  }).toEqual({ gunnery: 3, xp: 0, total: cost });
});

it.each([
  'body id',
  'origin device',
  'roster missions',
  'null force',
  'null standing',
  'invalid transaction date',
  'invalid roster XP',
] as const)(
  'rejects a malformed incoming save before it damages a campaign (%s)',
  async (part) => {
    await play();
    const bad = JSON.parse(JSON.stringify(record()));
    if (part === 'invalid transaction date')
      bad.body.finances.transactions[0].date = '3025-18-80';
    if (part === 'invalid roster XP')
      bad.body.rosterProjection.pilots[0].campaignXpEarned = {};
    if (part === 'null force') bad.body.forces[0][1] = null;
    if (part === 'null standing') bad.body.factionStandings.FS = null;
    if (part === 'body id') bad.body.id = 'another';
    if (part === 'origin device') delete bad.originDeviceId;
    if (part === 'roster missions') bad.body.rosterProjection.missions = null;
    const before = stored();
    expect((await saveOver(bad)).status).toBe(422);
    expect(stored()).toEqual(before);
  },
);

it('warns when neither the design tables nor the original have a roster design', async () => {
  await play();
  cutOff();
  damageNewest('design tables');
  db()
    .prepare('DELETE FROM campaign_unit_construction WHERE campaign_id=?')
    .run(ID);
  expect((await look())?.save?.lost.designs).toEqual(['Locust LCT-1V']);
});

it('never substitutes a different design with the same unit ID', async () => {
  await play();
  cutOff();
  damageNewest('different design');
  const preview = await look();
  expect(preview?.save?.lost.designs).toEqual(['Locust LCT-1M']);
  const a = await repair();
  expect(readCampaignUnitConstruction(db(), a.campaignId, 'unit-a')).toBeNull();
  expect(readCampaignUnitConstruction(db(), ID, 'unit-a')?.unitRef).toBe(
    'locust-lct-1v',
  );
});

describe('recounting a repaired battle after correction', () => {
  const matchId = 'won';
  const receipts = () =>
    db()
      .prepare(
        'SELECT * FROM campaign_combat_outcome_inbox WHERE campaign_id=?',
      )
      .all(ID);
  const original = () => [stored(), history(), xpRows(), receipts()];
  const pool = (id: string) => readCampaignJournalState(db(), id).salvagePool;
  const career = () => {
    const { career, skills } = vaultPilot();
    return {
      xp: career!.xp,
      total: career!.totalXpEarned,
      gunnery: skills.gunnery,
    };
  };
  const launch = () => ({
    [matchId]: {
      units: { 'unit-a': { rosterUnitId: 'unit-a' } },
      complete: true,
      recordedOn: first().body.currentDate,
    },
  });

  function won(): ICombatOutcome {
    const battle = wounded(matchId);
    return {
      ...battle,
      report: { ...battle.report, winner: GameSide.Player },
      unitDeltas: battle.unitDeltas
        .filter((d) => !d.playedBy)
        .map((delta) => {
          const destroyed = delta.side === GameSide.Opponent;
          return {
            ...delta,
            destroyed,
            finalStatus: destroyed
              ? UnitFinalStatus.Destroyed
              : UnitFinalStatus.Intact,
            armorRemaining: destroyed ? { CT: 0, LT: 0 } : WHOLE,
            internalsRemaining: destroyed ? { CT: 0, LT: 0 } : WHOLE,
            destroyedLocations: destroyed ? ['CT'] : [],
          };
        }),
    };
  }

  async function settle(id: string, outcome: ICombatOutcome) {
    const saved = record(id);
    const pilots = [vaultPilot()];
    const plan = saved.body.coopSession ? planCoopBattle : planSavedBattle;
    const settled = plan(saved, outcome, pilots, saved.savedAt);
    creditBattlePilots(
      getPilotRepository(),
      pilots,
      settled.plan,
      settled.roster,
    );
    const credit = campaignPilotRecords(id, settled.roster);
    if (saved.body.coopSession) {
      applyCampaignPilotRecords(db(), credit);
      await saveCoopRecord(
        writableCoopRecord(id)!,
        settled.body,
        saved.savedAt,
      );
    } else {
      expect(
        (
          await call(rosterHandler, 'POST', {
            ...credit,
            corrections: saved.body.battleCorrections?.length ?? 0,
          })
        ).status,
      ).toBe(200);
      await put(settled.body, id);
    }
  }

  async function correct(id: string, target = matchId, hits = 2) {
    const result = await call(
      correctionHandler,
      'POST',
      {
        matchId: target,
        baseVersion: record(id).version,
        reason: 'Another pilot hit',
        correction: { pilotHits: { 'unit-a': hits } },
      },
      id,
    );
    expect(result.status).toBe(200);
    const pending = record(id).body.pendingBattleOutcomes![0]!;
    expect(pending.unitDeltas[0]!.pilotState.wounds).toBe(hits);
    return pending;
  }

  it.each([false, true])(
    'keeps pilot credit after a correction, paid training %s',
    async (paid) => {
      const { cost } = getPilotService().canImproveGunnery(vaultPilot());
      if (cost === null) throw new Error('No training');
      getPilotRepository().addXp(pilotId, cost - 1);
      await put({ ...first().body, battleUnitManifests: launch() });
      await settle(ID, won());
      expect(career().xp).toBe(cost);
      if (paid)
        expect(
          (await call(trainHandler, 'POST', { purchaseId: 'gunnery' }, pilotId))
            .status,
        ).toBe(200);
      const expected = career();
      cutOff();
      const source = original();
      const copy = await repair();
      const id = copy.campaignId;
      await settle(id, copy.body.pendingBattleOutcomes![0]!);
      expect(career()).toEqual(expected);
      for (let i = 0; i < 2; i++) {
        await settle(id, await correct(id));
        expect(original()).toEqual(source);
        expect(career()).toEqual(expected);
      }
      await count(wounded('fresh'), id);
      expect(career().xp).toBe(expected.xp + 1);
    },
  );

  it('keeps an outside roster credit received after the repaired battle counted', async () => {
    await put({ ...first().body, battleUnitManifests: launch() });
    await settle(ID, won());
    cutOff();
    const source = original();
    const copy = await repair();
    const id = copy.campaignId;
    await settle(id, copy.body.pendingBattleOutcomes![0]!);
    const earlier = career();
    applyCampaignPilotRecords(db(), {
      campaignId: 'other',
      pilots: [{ pilotId, earned: 7, unspent: 7 }],
    });
    const expected = career();
    expect(expected.xp).toBe(earlier.xp + 7);
    await settle(id, await correct(id));
    expect(original()).toEqual(source);
    expect(career()).toEqual(expected);
  });

  describe.each(['gunnery', 'piloting'] as const)(
    'paid %s before the original correction',
    (skill) => {
      it.each([
        { copies: 0 },
        { copies: 1 },
        { copies: 2 },
        { copies: 1, relief: 'current' },
        { copies: 1, relief: 'receipt only' },
        { copies: 1, relief: 'legacy' },
        { copies: 1, relief: 'ambiguous' },
        { copies: 1, relief: 'old copy', recount: true },
        ...['current', 'receipt only', 'no correction', 'legacy'].flatMap(
          (relief) =>
            [false, true].map((recount) => ({ copies: 1, relief, recount })),
        ),
      ])(
        'remembers a purchase through $copies zero-point copies, relief $relief, deleted after recount $recount',
        async (scenario) => {
          const { copies, relief } = scenario;
          const deleted = 'recount' in scenario;
          const gun = skill === 'gunnery';
          const service = getPilotService();
          const { cost } = gun
            ? service.canImproveGunnery(vaultPilot())
            : service.canImprovePiloting(vaultPilot());
          if (cost === null) throw new Error('No training');
          getPilotRepository().addXp(pilotId, cost - 1);
          await put({ ...first().body, battleUnitManifests: launch() });
          await settle(ID, won());
          expect(
            (
              await call(
                gun ? trainHandler : pilotTraining,
                'POST',
                { purchaseId: 'first-skill' },
                pilotId,
              )
            ).status,
          ).toBe(200);
          const outside = relief === 'legacy' ? 0 : 1;
          if (outside)
            applyCampaignPilotRecords(db(), {
              campaignId: 'outside',
              pilots: [{ pilotId, earned: 1, unspent: 1 }],
            });
          const expected = career();
          await settle(ID, await correct(ID, matchId, 6));
          let replacement: string | undefined;
          if (relief) {
            const { body } = record();
            const roster = body.rosterProjection!;
            replacement = service.createPilot({
              identity: { name: 'Deb' },
              type: PilotType.Persistent,
              skills: { gunnery: 4, piloting: 5 },
            }).id!;
            await put({
              ...body,
              rosterProjection: {
                ...roster,
                units: roster.units.map((unit) => ({
                  ...unit,
                  pilotId: replacement!,
                })),
                pilots: [
                  ...roster.pilots,
                  {
                    ...first().body.rosterProjection!.pilots[0]!,
                    pilotName: 'Deb',
                    pilotId: replacement,
                  },
                ],
              },
            });
            await count(wounded('relief', replacement));
            expect(getPilotRepository().getById(replacement)?.career?.xp).toBe(
              1,
            );
            if (relief !== 'current' && relief !== 'no correction')
              db()
                .prepare(
                  "UPDATE campaign_authority_migration SET payload=json_remove(payload,'$.pilotXpPayments') WHERE campaign_id=?",
                )
                .run(ID);
            if (
              relief === 'legacy' ||
              relief === 'ambiguous' ||
              relief === 'no correction'
            )
              db()
                .prepare(
                  "UPDATE campaign_authority_migration SET payload=json_remove(payload,'$.correctedPilotSpending') WHERE campaign_id=?",
                )
                .run(ID);
            if (deleted) {
              cutOff();
              const source = stored();
              const latest = await repair();
              if (scenario.recount)
                await count(
                  latest.body.pendingBattleOutcomes![0]!,
                  latest.campaignId,
                );
              if (relief === 'old copy')
                db()
                  .prepare(
                    "UPDATE campaign_authority_migration SET payload=json_remove(payload,'$.repairOf.spent') WHERE campaign_id=?",
                  )
                  .run(latest.campaignId);
              expect(
                (await call(idHandler, 'DELETE', undefined, latest.campaignId))
                  .status,
              ).toBe(204);
              expect(stored()).toEqual(source);
            }
            expect(
              db()
                .prepare(
                  "UPDATE campaign_battle_saves SET save=X'00' WHERE campaign_id=? AND version=(SELECT MAX(version) FROM campaign_battle_saves WHERE campaign_id=?)",
                )
                .run(ID, ID).changes,
            ).toBe(1);
          }
          let id = ID;
          for (let i = 0; i < copies; i++) {
            if (!deleted || i) cutOff(id);
            const before = stored(id);
            if (relief === 'ambiguous') {
              expect(await look(id)).toMatchObject({
                save: null,
                detail: expect.stringMatching(/pilot.*experience/i),
              });
              expect(stored(id)).toEqual(before);
              expect(career()).toEqual(expected);
              return;
            }
            const copy = await repair(id);
            await settle(copy.campaignId, copy.body.pendingBattleOutcomes![0]!);
            expect(stored(id)).toEqual(before);
            id = copy.campaignId;
          }
          if (replacement)
            expect(getPilotRepository().getById(replacement)?.career?.xp).toBe(
              0,
            );
          expect(career()).toEqual(expected);
          await settle(id, await correct(id, matchId, 1));
          const restored = career();
          await count(wounded('later'), id);
          expect(vaultPilot().skills[skill]).toBe(gun ? 3 : 4);
          expect([restored, career()]).toEqual([
            expected,
            { ...expected, xp: outside + 1, total: cost + outside + 1 },
          ]);
        },
      );
    },
  );

  it.each([false, true])(
    'reopens an older save after deleting a later recount (spent first award %s)',
    async (spent) => {
      await put(first().body);
      await count(wounded('battle-1'));
      if (spent) {
        expect(getPilotRepository().spendXp(pilotId, 1).success).toBe(true);
        applyCampaignPilotRecords(db(), {
          campaignId: 'between',
          pilots: [{ pilotId, earned: 1, unspent: 1 }],
        });
      }
      await count(wounded('battle-2'));
      cutOff();
      const latest = await repair();
      await count(latest.body.pendingBattleOutcomes![0]!, latest.campaignId);
      expect(
        (await call(idHandler, 'DELETE', undefined, latest.campaignId)).status,
      ).toBe(204);
      damageNewest('authority');
      applyCampaignPilotRecords(db(), {
        campaignId: 'outside',
        pilots: [{ pilotId, earned: 1, unspent: 1 }],
      });
      const before = stored();
      expect((await look())?.save?.version).toBe(1);
      const older = await repair();
      await count(older.body.pendingBattleOutcomes![0]!, older.campaignId);
      expect(stored()).toEqual(before);
      expect(career()).toMatchObject({ xp: 2, total: spent ? 3 : 2 });
    },
  );

  describe.each(['correction', 'fallback'])('shared pilot after %s', (mode) => {
    it.each([
      { trained: false, reverse: false },
      { trained: true, reverse: false },
      { trained: false, reverse: true },
      { trained: true, reverse: true },
    ])(
      'keeps the other company’s award in place (trained $trained, reverse $reverse)',
      async ({ trained, reverse }) => {
        const other = 'second-company';
        const [a, b] = reverse ? [other, ID] : [ID, other];
        const fallback = mode === 'fallback';
        if (trained) getPilotRepository().addXp(pilotId, fallback ? 197 : 198);
        const start = async (id: string) => {
          const initial = first();
          const envelope = {
            ...initial,
            campaignId: id,
            body: {
              ...initial.body,
              id,
              rosterProjection: {
                ...initial.body.rosterProjection!,
                campaignId: id,
              },
              battleUnitManifests: launch(),
            },
          };
          expect(
            (await call(idHandler, 'PUT', { envelope, baseVersion: 0 }, id))
              .status,
          ).toBe(200);
        };
        const win = async (id: string, match: string) => {
          const battle = won();
          await settle(id, {
            ...battle,
            matchId: match,
            report: { ...battle.report, matchId: match },
          });
        };
        const fallbackCopy = async (id: string, discarded: boolean) => {
          cutOff(id);
          if (discarded)
            expect(
              db()
                .prepare(
                  "UPDATE campaign_battle_saves SET save=X'00' WHERE campaign_id=? AND version>1",
                )
                .run(id).changes,
            ).toBe(1);
          const source = stored(id);
          expect((await look(id))?.save?.source).toBe('battle');
          const copy = await repair(id);
          await settle(copy.campaignId, copy.body.pendingBattleOutcomes![0]!);
          expect(stored(id)).toEqual(source);
          return copy.campaignId;
        };
        await start(a);
        await settle(a, won());
        if (fallback) await win(a, 'lost-first');
        await start(b);
        await win(b, 'second');
        if (trained) await win(b, 'lost-second');
        const second = stored(b);
        let active = a;
        if (fallback) active = await fallbackCopy(a, true);
        else await settle(a, await correct(a, matchId, 6));
        expect(stored(b)).toEqual(second);
        if (trained) {
          expect(career().xp).toBe(200);
          expect(
            (await call(trainHandler, 'POST', { purchaseId: 'train' }, pilotId))
              .status,
          ).toBe(200);
          if (fallback) await win(active, 'fresh-first');
          else await settle(a, await correct(a, matchId, 1));
          expect(career()).toEqual({ xp: 1, total: 201, gunnery: 3 });
        }
        const expected = career();
        const firstCompany = stored(active);
        const otherCopy = await fallbackCopy(b, trained);
        const recounted = career();
        await win(otherCopy, 'fresh-second');
        expect([recounted, career()]).toEqual([
          expected,
          { ...expected, xp: expected.xp + 1, total: expected.total + 1 },
        ]);
        expect(stored(active)).toEqual(firstCompany);
        const again = career();
        await fallbackCopy(active, false);
        expect(career()).toEqual(again);
      },
    );
  });

  describe.each(['ordinary', 'co-op'])('%s payment order', (mode) => {
    it.each([
      { order: 'outside then training then loss', initial: 198, expected: 0 },
      { order: 'loss then training then outside', initial: 198, expected: 1 },
      { order: 'outside then loss', initial: 198, expected: 200 },
      { order: 'training then outside then loss', initial: 199, expected: 1 },
      { order: 'training then loss then outside', initial: 199, expected: 1 },
      {
        order: 'outside then training then loss then outside',
        initial: 198,
        expected: 1,
      },
      { order: 'loss then outside then training', initial: 198, expected: 1 },
      { order: 'outside then loss then training', initial: 198, expected: 0 },
    ])(
      'conserves payments through $order',
      async ({ order, initial, expected }) => {
        getPilotRepository().addXp(pilotId, initial);
        const coopSession =
          mode === 'co-op'
            ? { mode: 'host' as const, matchId: 'session' }
            : undefined;
        await put({
          ...first().body,
          battleUnitManifests: launch(),
          coopSession,
        });
        const victory = (id: string) => {
          const result = won();
          return {
            ...result,
            matchId: id,
            report: { ...result.report, matchId: id },
          };
        };
        await settle(ID, won());
        let outside = 0;
        for (const action of order.split(' then ')) {
          if (action === 'training') {
            expect(
              (
                await call(
                  trainHandler,
                  'POST',
                  { purchaseId: 'vault-training' },
                  pilotId,
                )
              ).status,
            ).toBe(200);
          } else if (action === 'outside') {
            outside++;
            applyCampaignPilotRecords(db(), {
              campaignId: 'other',
              pilots: [{ pilotId, earned: outside, unspent: outside }],
            });
          } else await settle(ID, victory('excluded'));
        }
        const trained = order.includes('training');
        const before = career();
        expect(before.xp).toBe(initial + 2 + outside - (trained ? 200 : 0));
        cutOff();
        db()
          .prepare(
            "UPDATE campaign_battle_saves SET save=X'00' WHERE campaign_id=? AND version>1",
          )
          .run(ID);
        const source = original();
        const copy = await repair();
        expect(copy.body.battleCorrections?.at(-1)?.lost.battleIds).toEqual([
          'excluded',
        ]);
        const id = copy.campaignId;
        await settle(id, copy.body.pendingBattleOutcomes![0]!);
        expect(original()).toEqual(source);
        const retained = career();
        await settle(id, victory('fresh'));
        const total = expected + (trained ? 200 : 0);
        expect([retained, career()]).toEqual([
          { xp: expected, total, gunnery: trained ? 3 : 4 },
          { xp: expected + 1, total: total + 1, gunnery: trained ? 3 : 4 },
        ]);
      },
    );
  });

  it.each([
    { elsewhere: 0, waiting: 1 },
    { elsewhere: 1, waiting: 1 },
    { elsewhere: 7, waiting: 1 },
    { elsewhere: 1, waiting: 2 },
  ])(
    'keeps paid training and $elsewhere outside XP when correcting an older fallback with $waiting waiting',
    async ({ elsewhere, waiting }) => {
      const { cost } = getPilotService().canImproveGunnery(vaultPilot());
      if (cost === null) throw new Error('No training');
      getPilotRepository().addXp(pilotId, cost - waiting - 1);
      const battle = (id: string) => {
        const result = won();
        return {
          ...result,
          matchId: id,
          report: { ...result.report, matchId: id },
        };
      };
      const pending = [won(), battle('second')].slice(0, waiting);
      await put({
        ...first().body,
        coopSession: { mode: 'host', matchId: 'session' },
        pendingBattleOutcomes: pending,
      });
      for (const outcome of pending) await settle(ID, outcome);
      await settle(ID, battle('lost'));
      expect(career().xp).toBe(cost);
      expect(
        (await call(trainHandler, 'POST', { purchaseId: 'gunnery' }, pilotId))
          .status,
      ).toBe(200);
      if (elsewhere)
        expect(
          (
            await call(rosterHandler, 'POST', {
              campaignId: 'other',
              corrections: 0,
              pilots: [{ pilotId, earned: elsewhere, unspent: elsewhere }],
            })
          ).status,
        ).toBe(200);
      const expected = { xp: elsewhere, total: cost + elsewhere, gunnery: 3 };
      expect(career()).toEqual(expected);
      cutOff();
      db()
        .prepare(
          "UPDATE campaign_battle_saves SET save=X'00' WHERE campaign_id=? AND version > 1",
        )
        .run(ID);
      const source = original();
      const copy = await repair();
      expect(copy.body.battleCorrections?.at(-1)?.lost.battleIds).toEqual([
        'lost',
      ]);
      const id = copy.campaignId;
      const recount = async () => {
        const outcomes = record(id).body.pendingBattleOutcomes!;
        expect(outcomes).toHaveLength(waiting);
        for (const outcome of outcomes) await settle(id, outcome);
      };
      await recount();
      const last = readSaveBeforeBattle(db(), id, pending.at(-1)!.matchId);
      expect(
        last?.pilots.find(({ pilot }) => pilot.id === pilotId)?.credited,
      ).toBe(waiting);
      expect(career()).toEqual(expected);
      const salvage = pool(id);
      expect(salvage).toBeGreaterThan(0);
      for (let i = 0; i < 2; i++) {
        await correct(id);
        await recount();
        expect(original()).toEqual(source);
        expect(pool(id)).toBe(salvage);
        expect(career()).toEqual(expected);
      }
      await settle(id, battle('fresh'));
      expect(career().xp).toBe(elsewhere + 1);
      const fresh = await correct(id, 'fresh');
      expect(career()).toEqual(expected);
      await settle(id, fresh);
      expect(career()).toEqual({
        ...expected,
        xp: elsewhere + 1,
        total: expected.total + 1,
      });
    },
  );

  it.each(['before', 'after', 'none', 'untrained'])(
    'keeps vault purchases between corrections with outside credit %s',
    async (timing) => {
      const { cost } = getPilotService().canImproveGunnery(vaultPilot());
      if (cost === null) throw new Error('No training');
      getPilotRepository().addXp(pilotId, cost - (timing === 'before' ? 2 : 1));
      await put({
        ...first().body,
        coopSession: { mode: 'host', matchId: 'session' },
      });
      await settle(ID, won());
      const later = won();
      await settle(ID, {
        ...later,
        matchId: 'later',
        report: { ...later.report, matchId: 'later' },
      });
      cutOff();
      damageNewest('missing player delta');
      const source = original();
      const copy = await repair();
      const id = copy.campaignId;
      await settle(id, copy.body.pendingBattleOutcomes![0]!);
      await settle(id, await correct(id));
      const outside = () =>
        applyCampaignPilotRecords(db(), {
          campaignId: 'other',
          pilots: [{ pilotId, earned: 1, unspent: 1 }],
        });
      if (timing === 'before') outside();
      if (timing !== 'untrained') {
        expect(
          (
            await call(
              trainHandler,
              'POST',
              { purchaseId: 'training' },
              pilotId,
            )
          ).status,
        ).toBe(200);
        expect(career()).toEqual({ gunnery: 3, xp: 0, total: cost });
      }
      if (timing === 'after' || timing === 'untrained') outside();
      const expected = career();
      const salvage = pool(id);
      for (const hits of [1, 6, 6, 1, 2]) {
        await settle(id, await correct(id, matchId, hits));
        const lost = Number(timing === 'untrained' && hits === 6);
        expect(career()).toEqual({
          ...expected,
          xp: expected.xp - lost,
          total: expected.total - lost,
        });
        // A fatal result has no award. Its old paid receipt must not
        // absorb a point from the next battle.
        expect(
          db()
            .prepare(
              'SELECT credited FROM pilot_campaign_xp WHERE campaign_id=? AND pilot_id=?',
            )
            .pluck()
            .get(id, pilotId),
        ).toBe(hits === 6 ? 0 : 1);
        expect(original()).toEqual(source);
        expect(pool(id)).toBe(salvage);
      }
    },
  );

  it.each([
    { initial: 'lost', trained: true, outside: 1, deleteFirst: true },
    { initial: 'won', trained: false, outside: 1, deleteFirst: true },
    { initial: 'lost', trained: true, outside: 0 },
    { initial: 'fatal win', trained: true, outside: 1 },
    { initial: 'lost', trained: false, outside: 1 },
    { initial: 'won', trained: true, outside: 0 },
    { initial: 'won', trained: true, outside: 1 },
    { initial: 'won', trained: false, outside: 0 },
  ])(
    'counts a recovered award once after correction and recreation ($initial, training $trained, outside $outside)',
    async ({ initial, trained, outside, deleteFirst }) => {
      const { cost } = getPilotService().canImproveGunnery(vaultPilot());
      if (cost === null) throw new Error('No training');
      getPilotRepository().addXp(pilotId, cost - 1);
      const fatal = lostBattle(matchId);
      const victory = won();
      const outcome =
        initial === 'lost'
          ? fatal
          : initial === 'won'
            ? victory
            : {
                ...victory,
                unitDeltas: victory.unitDeltas.map((unit) =>
                  unit.side === GameSide.Player
                    ? { ...unit, pilotState: fatal.unitDeltas[0]!.pilotState }
                    : unit,
                ),
              };
      await put({
        ...first().body,
        coopSession: { mode: 'host', matchId: 'session' },
      });
      await settle(ID, outcome);
      cutOff();
      const source = original();
      const openCopy = async () => {
        const copy = await repair();
        await settle(copy.campaignId, copy.body.pendingBattleOutcomes![0]!);
        return copy.campaignId;
      };
      let id = await openCopy();
      const correctHits = async (hits: number) =>
        settle(id, await correct(id, matchId, hits));
      if (initial !== 'won') {
        expect(career().xp).toBe(cost - 1);
        await correctHits(1);
      }
      expect(career().xp).toBe(cost);
      if (trained)
        expect(
          (await call(trainHandler, 'POST', { purchaseId: 'skill' }, pilotId))
            .status,
        ).toBe(200);
      if (outside)
        applyCampaignPilotRecords(db(), {
          campaignId: 'outside',
          pilots: [{ pilotId, earned: outside, unspent: outside }],
        });
      const expected = career();
      const salvage = pool(id);
      const missing = trained ? 0 : 1;
      const fatalCareer = {
        ...expected,
        xp: expected.xp - missing,
        total: expected.total - missing,
      };
      if (deleteFirst) {
        expect((await call(idHandler, 'DELETE', undefined, id)).status).toBe(
          204,
        );
        id = await openCopy();
        if (initial !== 'won') await correctHits(1);
        expect(career()).toEqual(expected);
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        await correctHits(6);
        expect(career()).toEqual(fatalCareer);
        if (attempt > 0) {
          expect((await call(idHandler, 'DELETE', undefined, id)).status).toBe(
            204,
          );
          const previous = id;
          id = await openCopy();
          expect(id).not.toBe(previous);
          expect(career()).toEqual(initial === 'won' ? expected : fatalCareer);
        }
        if (!attempt || initial !== 'won') await correctHits(1);
        expect(career()).toEqual(expected);
        expect(pool(id)).toBe(salvage);
        expect(original()).toEqual(source);
      }
      // Delete with a live award, then correct the replacement. A point
      // still available to spend must remain reversible.
      expect((await call(idHandler, 'DELETE', undefined, id)).status).toBe(204);
      id = await openCopy();
      if (initial === 'won') await correctHits(6);
      expect(career()).toEqual(fatalCareer);
      // The fatal pilot cannot fly another mission. A later roster
      // payment must still be independent of the corrected result.
      expect(
        (
          await call(rosterHandler, 'POST', {
            campaignId: id,
            corrections: record(id).body.battleCorrections!.length,
            pilots: [{ pilotId, earned: 1, unspent: 1 }],
          })
        ).status,
      ).toBe(200);
      const afterFresh = {
        ...fatalCareer,
        xp: fatalCareer.xp + 1,
        total: fatalCareer.total + 1,
      };
      expect(career()).toEqual(afterFresh);
      expect((await call(idHandler, 'DELETE', undefined, id)).status).toBe(204);
      id = await openCopy();
      if (initial !== 'won') await correctHits(1);
      expect(career()).toEqual({
        ...expected,
        xp: expected.xp + 1,
        total: expected.total + 1,
      });
      expect(original()).toEqual(source);
    },
  );

  it.each([
    { trained: true, hits: 6, outside: 0 },
    { trained: true, hits: 6, outside: 1 },
    { trained: false, hits: 6, outside: 0 },
    { trained: false, hits: 6, outside: 1 },
    { trained: true, hits: 2, outside: 0 },
    { trained: true, hits: 2, outside: 1 },
  ])(
    'repairs a damaged copy without returning spent credit (training $trained, hits $hits, outside $outside)',
    async ({ trained, hits, outside }) => {
      const { cost } = getPilotService().canImproveGunnery(vaultPilot());
      if (cost === null) throw new Error('No training');
      getPilotRepository().addXp(pilotId, cost - 1);
      await put({
        ...first().body,
        coopSession: { mode: 'host', matchId: 'session' },
      });
      await settle(ID, won());
      cutOff();
      const source = original();
      const countCopy = async (id: string) => {
        const copy = await repair(id);
        await settle(copy.campaignId, copy.body.pendingBattleOutcomes![0]!);
        return copy.campaignId;
      };
      let id = await countCopy(ID);
      if (trained)
        expect(
          (await call(trainHandler, 'POST', { purchaseId: 'skill' }, pilotId))
            .status,
        ).toBe(200);
      if (outside)
        applyCampaignPilotRecords(db(), {
          campaignId: 'outside',
          pilots: [{ pilotId, earned: outside, unspent: outside }],
        });
      const expected = career();
      const salvage = pool(id);
      for (let depth = 0; depth < 2; depth++) {
        await settle(id, await correct(id, matchId, hits));
        const afterCorrection = career();
        cutOff(id);
        const damaged = stored(id);
        const nested = await countCopy(id);
        expect(career()).toEqual(afterCorrection);
        await settle(nested, await correct(nested, matchId, 1));
        expect(career()).toEqual(expected);
        expect(pool(nested)).toBe(salvage);
        expect(stored(id)).toEqual(damaged);
        expect(original()).toEqual(source);
        id = nested;
      }
      // The next fallback contains a different result. The old price
      // must not swallow a later roster payment while that result waits.
      await settle(id, await correct(id, matchId, 6));
      const fresh = won();
      await settle(id, {
        ...fresh,
        matchId: 'different',
        report: { ...fresh.report, matchId: 'different' },
      });
      cutOff(id);
      const later = await repair(id);
      expect(ids(later.body.pendingBattleOutcomes)).toEqual(['different']);
      const before = career();
      applyCampaignPilotRecords(db(), {
        campaignId: later.campaignId,
        pilots: [{ pilotId, earned: 1, unspent: 1 }],
      });
      expect(career().xp).toBe(before.xp + 1);
      expect(original()).toEqual(source);
    },
  );

  it.each([
    { depth: 1, trained: false, outside: 0, hits: 1 },
    { depth: 2, trained: false, outside: 7, hits: 1 },
    { depth: 2, trained: true, outside: 7, hits: 1 },
    { depth: 1, trained: false, outside: 7, hits: 6 },
  ])(
    'conserves career XP when deleting a repair lineage (depth $depth, training $trained, outside $outside, final hits $hits)',
    async ({ depth, trained, outside, hits }) => {
      getPilotRepository().addXp(pilotId, 199);
      await put({
        ...first().body,
        coopSession: { mode: 'host', matchId: 'session' },
      });
      await settle(ID, won());
      cutOff();
      const source = original();
      const recount = async (parent: string) => {
        const copy = await repair(parent);
        await settle(copy.campaignId, copy.body.pendingBattleOutcomes![0]!);
        return copy.campaignId;
      };
      let id = await recount(ID);
      const copies = [id];
      for (let i = 0; i < depth; i++) {
        await settle(id, await correct(id, matchId, 6));
        expect(career().xp).toBe(199);
        cutOff(id);
        id = await recount(id);
        copies.push(id);
        await settle(id, await correct(id, matchId, 1));
        expect(career().xp).toBe(200);
      }
      if (trained)
        expect(
          (
            await call(
              trainHandler,
              'POST',
              { purchaseId: 'descendant' },
              pilotId,
            )
          ).status,
        ).toBe(200);
      if (outside)
        applyCampaignPilotRecords(db(), {
          campaignId: 'outside',
          pilots: [{ pilotId, earned: outside, unspent: outside }],
        });
      const expected = career();
      if (hits === 6) await settle(id, await correct(id, matchId, 6));
      if (depth === 2) {
        expect(
          (await call(idHandler, 'DELETE', undefined, copies.shift()!)).status,
        ).toBe(204);
        expect((await look())?.repaired?.campaignId).toBe(id);
        expect((await repair()).campaignId).toBe(id);
        expect(career()).toEqual(expected);
      }
      for (const copy of copies.reverse())
        expect((await call(idHandler, 'DELETE', undefined, copy)).status).toBe(
          204,
        );
      for (let i = 0; i < 2; i++) {
        id = await recount(ID);
        expect(career()).toEqual(expected);
        expect(original()).toEqual(source);
        await settle(id, await correct(id, matchId, 6));
        const removed = Number(!trained);
        expect(career()).toEqual({
          ...expected,
          xp: expected.xp - removed,
          total: expected.total - removed,
        });
        expect((await call(idHandler, 'DELETE', undefined, id)).status).toBe(
          204,
        );
      }
    },
  );

  it('withholds repair when a deleted descendant has an unreadable battle list', async () => {
    await put({ ...first().body, battleUnitManifests: launch() });
    await settle(ID, won());
    cutOff();
    const source = original();
    const copy = await repair();
    await settle(copy.campaignId, copy.body.pendingBattleOutcomes![0]!);
    expect(
      (await call(idHandler, 'DELETE', undefined, copy.campaignId)).status,
    ).toBe(204);
    const before = career();
    db()
      .prepare(
        "UPDATE campaign_authority_migration SET payload=json_set(payload, '$.repairOf.waiting', 'broken') WHERE campaign_id=?",
      )
      .run(copy.campaignId);
    expect(await look()).toMatchObject({
      save: null,
      detail: expect.stringMatching(/pilot.*experience/i),
    });
    expect(
      (await call(repairHandler, 'POST', { source: 'battle', version: 1 }))
        .status,
    ).toBe(404);
    expect(original()).toEqual(source);
    expect(career()).toEqual(before);
  });

  it.each(['plain', 'copy', 'backup', 'twice'])(
    'keeps one share of co-op salvage through %s',
    async (kind) => {
      const coopSession = { mode: 'host' as const, matchId: 'session' };
      if (kind === 'backup') {
        const old = first();
        expect(
          saveCampaign(
            {
              ...old,
              body: {
                ...old.body,
                battleUnitManifests: launch(),
                pendingBattleOutcomes: [won()],
              },
            },
            0,
          ).kind,
        ).toBe('ok');
        expect(
          (await call(sharedHandler, 'POST', { action: 'add' })).status,
        ).toBe(200);
        await put({ ...record().body, coopSession });
      } else await put({ ...first().body, coopSession });
      await settle(ID, won());
      const expected = pool(ID);
      expect(expected).toBeGreaterThan(0);
      expect(receipts()).toHaveLength(1);
      if (kind === 'plain') {
        await settle(ID, await correct(ID));
        expect(pool(ID)).toBe(expected);
        return;
      }
      cutOff();
      if (kind === 'backup')
        db()
          .prepare(
            "UPDATE campaign_battle_saves SET save=X'00' WHERE campaign_id=?",
          )
          .run(ID);
      const source = original();
      const info = await look();
      const copy = await repair();
      const id = copy.campaignId;
      await settle(id, copy.body.pendingBattleOutcomes![0]!);
      const firstPool = pool(id);
      const balance = record(id).body.finances.balance;
      if (kind === 'twice') {
        cutOff(id);
        const preview = await look(id);
        const second = await repair(id);
        await settle(second.campaignId, second.body.pendingBattleOutcomes![0]!);
        expect([
          preview?.save?.lost.salvagePool,
          pool(second.campaignId),
        ]).toEqual([expected, expected]);
      } else {
        await settle(id, await correct(id));
        expect(record(id).body.finances.balance).toBe(balance);
        expect([info?.save?.lost.salvagePool, firstPool, pool(id)]).toEqual([
          expected,
          expected,
          expected,
        ]);
      }
      expect(original()).toEqual(source);
    },
  );
});
