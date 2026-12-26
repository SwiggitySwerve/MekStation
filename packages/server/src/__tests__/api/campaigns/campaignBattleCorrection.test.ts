/**
 * A counted battle is corrected from the save before it, through the real
 * routes: the campaign and its pilots go back, the corrected result waits and
 * counts once.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body } from 'node-mocks-http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICorrectableBattlesResponse } from '@/types/campaign/BattleCorrection';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { readNewestCampaignBackup } from '@/lib/campaign/authority/campaignBackupFiles';
import { savedBody } from '@/lib/campaign/battle/campaignBattleCorrection';
import { creditBattlePilots } from '@/lib/campaign/battle/creditBattlePilots';
import { planCoopBattle } from '@/lib/campaign/coop/coopBattleResult';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { campaignPilotRecords } from '@/lib/campaign/personnel/campaignPilotRecords';
import {
  outcomeFixture,
  unitDelta,
} from '@/lib/campaign/processors/__tests__/planBattleOutcome.scenarios';
import idHandler from '@/pages/api/campaigns/[id]';
import correctionHandler from '@/pages/api/campaigns/[id]/battle-corrections';
import sharedLogHandler from '@/pages/api/campaigns/[id]/shared-log';
import {
  campaignSaveNow,
  readSaveBeforeBattle,
} from '@/services/campaignPersistence/CampaignBattleSaves';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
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

let mockJournal = true;
jest.mock('@/lib/campaign/sync/campaignJournalAuthorityEnabled', () => ({
  isCampaignJournalAuthorityEnabled: () => mockJournal,
}));
useCampaignE2eEnvironment();

const ID = 'corrected';
const WHOLE = { CT: 10, LT: 8 };
let folder: string;
let pilotId: string;

beforeEach(async () => {
  mockJournal = true;
  folder = await mkdtemp(path.join(tmpdir(), 'battle-correction-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(folder, 'campaigns.db') }).initialize();
  pilotId = getPilotService().createPilot({
    identity: { name: 'Natasha' },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
  }).id!;
});
afterEach(async () => {
  resetSQLiteService();
  await rm(folder, { recursive: true, force: true });
});

async function call<T>(
  handler: (req: NextApiRequest, res: NextApiResponse) => unknown,
  method: 'GET' | 'PUT' | 'POST',
  body?: unknown,
): Promise<{ status: number; body: T }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id: ID },
    ...(body ? { body: body as Body } : {}),
  });
  await handler(req, res);
  return { status: res._getStatusCode(), body: res._getJSONData() as T };
}

const record = (): SerializedCampaign => {
  const read = readCampaign(ID);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
};
const vaultPilot = () => getPilotRepository().getById(pilotId)!;

async function put(body: SerializedCampaign['body']): Promise<void> {
  const now = readCampaign(ID);
  const baseVersion = now.kind === 'ok' ? now.record.version : 0;
  const envelope = {
    ...(now.kind === 'ok' ? now.record : first()),
    body,
  };
  const saved = await call<{ error?: string }>(idHandler, 'PUT', {
    envelope,
    baseVersion,
  });
  expect(saved).toMatchObject({ status: 200 });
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
async function count(outcome: ICombatOutcome): Promise<void> {
  const repository = getPilotRepository();
  const pilots = record().body.rosterProjection!.pilots.map(
    (entry) => repository.getById(entry.pilotId)!,
  );
  const settled = planCoopBattle(
    record(),
    outcome,
    pilots,
    '2026-12-24T12:01:00.000Z',
  );
  creditBattlePilots(repository, pilots, settled.plan, settled.roster);
  await put(settled.body);
  applyCampaignPilotRecords(
    getSQLiteService().getDatabase(),
    campaignPilotRecords(ID, settled.roster),
  );
}

const spare = (baseVersion: number, matchId = 'battle-1') => ({
  matchId,
  baseVersion,
  reason: 'The last volley missed.',
  correction: {
    winner: GameSide.Player,
    units: { 'unit-a': 'spared' },
    pilotHits: { 'unit-a': 1 },
  },
});

it.each(['backup', 'battle'])(
  'reads a schema 1 %s with the damage and credit already earned',
  async (source) => {
    mockJournal = false;
    await put(first().body);
    await count(
      outcomeFixture({
        matchId: 'prior',
        unitDeltas: [
          unitDelta('unit-a', {
            pilotRef: pilotId,
            armorRemaining: { CT: 5, LT: 6 },
          }),
        ],
      }),
    );
    const db = getSQLiteService().getDatabase();
    // The original persisted envelope predates both authority fields. Let the
    // production writers capture that row, without touching the kept copy.
    db.prepare(`UPDATE campaigns SET schema_version = 1,
    payload = json_remove(json_set(payload, '$.schemaVersion', 1), '$.instanceId', '$.authority')
    WHERE id = ?`).run(ID);
    const before = record();
    expect(
      before.body.unitCombatStates['unit-a']?.currentArmorPerLocation,
    ).toEqual({ CT: 5, LT: 6 });
    expect(before.body.rosterProjection?.pilots[0]?.campaignXpEarned).toBe(1);
    if (source === 'backup') {
      mockJournal = true;
      expect(
        (await call(sharedLogHandler, 'POST', { action: 'add' })).status,
      ).toBe(200);
    } else {
      await count(lostBattle('battle-1'));
    }
    const kept =
      source === 'backup'
        ? readNewestCampaignBackup(db, ID)!.backup
        : readSaveBeforeBattle(db, ID, 'battle-1')!;
    expect(kept.record.schemaVersion).toBe(1);
    expect(kept.record).not.toHaveProperty('instanceId');
    expect(kept.record).not.toHaveProperty('authority');
    const bytes = JSON.stringify(kept);
    expect(savedBody(kept)).toEqual(before.body);
    expect(JSON.stringify(kept)).toBe(bytes);
    const restored =
      source === 'backup'
        ? await call(sharedLogHandler, 'POST', {
            action: 'restore',
            baseVersion: record().version,
          })
        : await call(correctionHandler, 'POST', spare(record().version));
    expect(restored.status).toBe(200);
    const after = record();
    expect(after.instanceId).toBe(before.instanceId);
    expect(after.body.unitCombatStates).toEqual(before.body.unitCombatStates);
    expect(after.body.rosterProjection?.pilots).toEqual(
      before.body.rosterProjection?.pilots,
    );
    expect(vaultPilot().career?.xp).toBe(1);
  },
);

it.each(['current save', 'schema 1 replica'])(
  'does not invent a missing source identity for a %s',
  async (kind) => {
    await put(first().body);
    const save = campaignSaveNow(getSQLiteService().getDatabase(), ID)!;
    const record = { ...save.record };
    Reflect.deleteProperty(record, 'instanceId');
    if (kind === 'schema 1 replica') {
      record.schemaVersion = 1;
      record.authority = {
        role: 'replica',
        sourceInstanceId: 'elsewhere',
        grantId: 'grant',
        scopes: ['campaign'],
      };
    }
    expect(() => savedBody({ ...save, record })).toThrow(
      'The save before the battle is damaged.',
    );
  },
);

describe.each([true, false])('with the campaign log %s', (journal) => {
  beforeEach(() => {
    mockJournal = journal;
  });

  it('goes back, keeps the corrected result waiting and counts it once', async () => {
    await put(first().body);
    const before = record();
    const pilotBefore = vaultPilot();
    await count(lostBattle('battle-1'));
    // Played on: a day later, with another battle counted.
    await count(lostBattle('battle-2'));
    await put({
      ...record().body,
      currentDate: '3025-07-15T00:00:00.000Z',
    });
    // Whoever died in the first battle gets nothing from the next one.
    expect(vaultPilot().battleRecords?.map(({ matchId }) => matchId)).toEqual([
      'battle-1',
    ]);

    const listed = await call<ICorrectableBattlesResponse>(
      correctionHandler,
      'GET',
    );
    expect(listed.body.battles.map(({ matchId }) => matchId)).toEqual([
      'battle-2',
      'battle-1',
    ]);
    const [, battle] = listed.body.battles;
    expect(battle).toMatchObject({
      result: { winner: GameSide.Opponent, companyUnitsDestroyed: 1 },
      lost: {
        backTo: before.body.currentDate,
        from: '3025-07-15T00:00:00.000Z',
        battleIds: ['battle-2'],
      },
    });
    // The employer's unit was destroyed too, and is not the company's to correct.
    expect(battle?.units.map(({ unitId }) => unitId)).toEqual([
      'unit-a',
      'enemy-a',
    ]);
    expect(battle?.units[0]).toMatchObject({
      name: 'Locust LCT-1V',
      pilotName: 'Natasha',
      canSpare: true,
    });

    const corrected = await call<{ version: number }>(
      correctionHandler,
      'POST',
      spare(listed.body.version),
    );
    expect(corrected.status).toBe(200);
    const back = record();
    expect(back.version).toBe(corrected.body.version);
    expect(back.body.currentDate).toBe(before.body.currentDate);
    expect(back.body.rosterProjection).toEqual(before.body.rosterProjection);
    expect(back.body.finances).toEqual(before.body.finances);
    // The lost battle can never count again, the corrected one can.
    expect(back.body.processedBattleIds).toEqual(['battle-2']);
    expect(
      back.body.pendingBattleOutcomes?.map(({ matchId }) => matchId),
    ).toEqual(['battle-1']);
    expect(back.body.battleCorrections).toMatchObject([
      {
        matchId: 'battle-1',
        reason: 'The last volley missed.',
        before: { winner: GameSide.Opponent, pilotsKilled: 1 },
        after: { winner: GameSide.Player, pilotsKilled: 0 },
      },
    ]);
    expect(vaultPilot().battleRecords ?? []).toEqual(
      pilotBefore.battleRecords ?? [],
    );
    expect(vaultPilot().awards ?? []).toEqual(pilotBefore.awards ?? []);
    expect(vaultPilot().career?.xp).toBe(pilotBefore.career?.xp);

    const waiting = back.body.pendingBattleOutcomes![0]!;
    await count(waiting);
    const after = record().body;
    expect(after.processedBattleIds).toEqual(['battle-2', 'battle-1']);
    expect(after.rosterProjection?.pilots[0]).toMatchObject({
      wounds: 1,
      campaignMissions: 1,
    });
    expect(after.unitCombatStates?.['unit-a']?.currentArmorPerLocation).toEqual(
      WHOLE,
    );
    expect(vaultPilot().battleRecords).toMatchObject([
      { matchId: 'battle-1', result: 'victory', survived: true },
    ]);
    // Asked again with what the page saw then: nothing happens twice.
    const again = await call<{ error: string }>(
      correctionHandler,
      'POST',
      spare(listed.body.version),
    );
    expect(again.status).toBe(409);
    expect(record().body).toEqual(after);
  });

  it('can correct a corrected battle again', async () => {
    await put(first().body);
    await count(lostBattle('battle-1'));
    expect(
      (await call(correctionHandler, 'POST', spare(record().version))).status,
    ).toBe(200);
    // Not before the corrected result has counted.
    expect(
      (await call(correctionHandler, 'POST', spare(record().version))).status,
    ).toBe(422);
    await count(record().body.pendingBattleOutcomes![0]!);
    const second = await call(correctionHandler, 'POST', {
      ...spare(record().version),
      correction: { winner: 'draw' },
    });
    expect(second.status).toBe(200);
    expect(record().body.battleCorrections).toHaveLength(2);
    expect(vaultPilot().battleRecords ?? []).toEqual([]);
  });

  it('names a battle as lost only in the correction that lost it', async () => {
    await put(first().body);
    for (const id of ['battle-1', 'battle-2', 'battle-3'])
      await count(lostBattle(id));
    const correct = (matchId: string) =>
      call(correctionHandler, 'POST', spare(record().version, matchId));
    expect((await correct('battle-2')).status).toBe(200);
    await count(record().body.pendingBattleOutcomes![0]!);

    const { body } = await call<ICorrectableBattlesResponse>(
      correctionHandler,
      'GET',
    );
    expect(
      body.battles.find(({ matchId }) => matchId === 'battle-1')?.lost
        .battleIds,
    ).toEqual(['battle-2']);
    expect((await correct('battle-1')).status).toBe(200);
    const back = record().body;
    expect(back.battleCorrections?.map(({ lost }) => lost.battleIds)).toEqual([
      ['battle-3'],
      ['battle-2'],
    ]);
    // Neither may count, however late its result arrives.
    expect([...(back.processedBattleIds ?? [])].sort()).toEqual([
      'battle-2',
      'battle-3',
    ]);
    expect(vaultPilot().battleRecords ?? []).toEqual([]);
  });

  it('takes the lost battles off a pilot hired since, and keeps the pilot', async () => {
    await put(first().body);
    await count(lostBattle('battle-1'));
    // Had a record and experience of their own before the campaign hired them.
    const hired = getPilotService().createPilot({
      identity: { name: 'Joanna' },
      type: PilotType.Persistent,
      skills: { gunnery: 4, piloting: 5 },
    }).id!;
    const joanna = () => getPilotRepository().getById(hired)!;
    getSQLiteService()
      .getDatabase()
      .prepare('UPDATE pilots SET xp = 7, total_xp_earned = 7 WHERE id = ?')
      .run(hired);
    const before = joanna();
    expect(before.career?.xp).toBe(7);
    const { body } = record();
    const roster = body.rosterProjection!;
    await put({
      ...body,
      rosterProjection: {
        ...roster,
        units: roster.units.map((unit) => ({ ...unit, pilotId: hired })),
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
    const crew = lostBattle('battle-2', hired);
    await count({
      ...crew,
      unitDeltas: crew.unitDeltas.map((delta) =>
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
    });
    expect(joanna().battleRecords).toHaveLength(1);
    expect(joanna().career!.xp).toBeGreaterThan(7);

    expect(
      (await call(correctionHandler, 'POST', spare(record().version))).status,
    ).toBe(200);
    expect(
      record().body.rosterProjection?.pilots.map((entry) => entry.pilotId),
    ).toEqual([pilotId]);
    expect(joanna()).toMatchObject({
      name: before.name,
      career: { xp: 7, totalXpEarned: 7 },
    });
    expect(joanna().battleRecords ?? []).toEqual([]);
    expect(joanna().awards ?? []).toEqual(before.awards ?? []);
  });
});

it('keeps what a pilot did for another campaign since', async () => {
  await put(first().body);
  await count(lostBattle('battle-1'));
  const [own] = vaultPilot().battleRecords ?? [];
  getPilotRepository().update(pilotId, {
    battleRecords: [
      ...(vaultPilot().battleRecords ?? []),
      { ...own!, matchId: 'elsewhere', campaignId: 'other' },
    ],
  });
  await call(correctionHandler, 'POST', spare(record().version));
  expect(vaultPilot().battleRecords?.map(({ matchId }) => matchId)).toEqual([
    'elsewhere',
  ]);
});

it('refuses a correction it cannot make and changes nothing', async () => {
  await put(first().body);
  await count(lostBattle('battle-1'));
  const before = record();
  const { version } = before;
  for (const [request, status] of [
    [spare(version, 'unknown'), 422],
    [{ ...spare(version), reason: ' ' }, 400],
    [
      { ...spare(version), correction: { units: { nobody: 'destroyed' } } },
      422,
    ],
    [spare(version - 1), 409],
  ] as const)
    expect((await call(correctionHandler, 'POST', request)).status).toBe(
      status,
    );
  expect(record()).toEqual(before);
});

it('refuses a campaign whose log marker is damaged, as a save does', async () => {
  await put(first().body);
  await count(lostBattle('battle-1'));
  const before = record();
  const marker = getSQLiteService()
    .getDatabase()
    .prepare('UPDATE campaign_authority_migration SET payload = ?');
  expect(marker.run('{').changes).toBe(1);

  const refused = await call<{ error: string }>(
    correctionHandler,
    'POST',
    spare(before.version),
  );
  expect(refused).toMatchObject({
    status: 422,
    body: { error: expect.stringContaining('log is damaged') },
  });
  expect(record()).toEqual(before);
});

it('opens a database from version 37 unchanged, and corrects only battles counted from then on', async () => {
  await put(first().body);
  await count(lostBattle('battle-1'));
  const db = getSQLiteService().getDatabase();
  // What a version 37 build left behind: the battle counted, no save kept.
  db.exec(`DROP TABLE campaign_battle_saves;
           DELETE FROM migrations WHERE version = 38;`);
  const stored = () =>
    getSQLiteService().getDatabase().prepare('SELECT * FROM campaigns').all();
  const [rows, pilot] = [stored(), vaultPilot()];
  resetSQLiteService();
  getSQLiteService({ path: path.join(folder, 'campaigns.db') }).initialize();

  expect(
    getSQLiteService()
      .getDatabase()
      .prepare('SELECT max(version) FROM migrations')
      .pluck()
      .get(),
  ).toBe(38);
  expect(stored()).toEqual(rows);
  expect(vaultPilot()).toEqual(pilot);
  const old = await call(correctionHandler, 'POST', spare(record().version));
  expect(old.status).toBe(422);

  await count(lostBattle('battle-2'));
  const corrected = await call(
    correctionHandler,
    'POST',
    spare(record().version, 'battle-2'),
  );
  expect(corrected.status).toBe(200);
  expect(record().body.processedBattleIds).toEqual(['battle-1']);
});
