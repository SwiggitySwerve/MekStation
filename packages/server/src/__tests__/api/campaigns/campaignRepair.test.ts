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

import type { ICampaignRepairResponse } from '@/types/campaign/CampaignRepair';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { refuseCoopStartOnDamagedCampaign } from '@/api-routes/campaignCoopLifecycleBlock';
import { writeCampaignBackup } from '@/lib/campaign/authority/campaignBackupFiles';
import { readCampaignJournalState } from '@/lib/campaign/authority/campaignRecordJournalState';
import { campaignSnapshotCommand } from '@/lib/campaign/authority/campaignSourceGenesis';
import { creditBattlePilots } from '@/lib/campaign/battle/creditBattlePilots';
import { planCoopBattle } from '@/lib/campaign/coop/coopBattleResult';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { campaignPilotRecords } from '@/lib/campaign/personnel/campaignPilotRecords';
import {
  toJournalBatch,
  type ICampaignJournalEnvelope,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { resolveCampaignSeed } from '@/lib/campaign/utils/campaignRng';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import idHandler from '@/pages/api/campaigns/[id]';
import repairHandler from '@/pages/api/campaigns/[id]/repair';
import { campaignSaveNow } from '@/services/campaignPersistence/CampaignBattleSaves';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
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
    endSession: mockEnd,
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
const stored = () =>
  [
    'SELECT * FROM campaigns WHERE id = ?',
    `SELECT * FROM event_journal_events WHERE stream_id = ?
      ORDER BY stream_revision`,
    'SELECT * FROM event_journal_stream_heads WHERE stream_id = ?',
    'SELECT * FROM campaign_battle_saves WHERE campaign_id = ?',
    'SELECT * FROM campaign_unit_construction WHERE campaign_id = ?',
    'SELECT * FROM campaign_authority_migration WHERE campaign_id = ?',
  ].map((sql) => db().prepare(sql).all(ID));

const look = async (id = ID) =>
  (await call<ICampaignRepairResponse>(repairHandler, 'GET', undefined, id))
    .body.repair;

/** Repairs from the save the player was shown; the new campaign. */
async function repair(): Promise<SerializedCampaign> {
  const save = (await look())!.save!;
  const made = await call<{ campaignId: string }>(repairHandler, 'POST', {
    source: save.source,
    version: save.version,
  });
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
function cutOff(): void {
  db()
    .prepare(
      'UPDATE campaigns SET payload = substr(payload, 1, length(payload) / 2) WHERE id = ?',
    )
    .run(ID);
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
  expect(ids(vaultPilot().battleRecords)).toEqual([]);

  await count(repaired.body.pendingBattleOutcomes![0]!, repaired.campaignId);
  const again = vaultPilot();
  expect(again.battleRecords).toEqual(
    once.battleRecords!.map((entry) => ({
      ...entry,
      campaignId: repaired.campaignId,
      appliedOn: expect.anything(),
    })),
  );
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
  expect(await look()).toMatchObject({ damage: 'record', save: null });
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
    expect(mockEnd.mock.calls).toEqual([['m']]);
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
