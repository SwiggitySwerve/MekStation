/**
 * A co-op host's save that counts a battle brings its salvage to the players'
 * shared pool, once per match id, whatever became of the live connection.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  deriveCoopBattleConsequences,
  reconcileCoopBattle,
} from '@/lib/campaign/coop/reconcileCoopBattle';
import { squadWreckIsLost } from '@/lib/campaign/salvage/salvageEngine';
import { readDurableCampaignArtifactUse } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
  type ICampaignHostRegistryEntry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import correctionHandler from '@/pages/api/campaigns/[id]/battle-corrections';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay';

import {
  bearerOf,
  callId,
  createJournalNative,
  disjointCampaign,
  envelopeOf,
  eventTypes,
  mintIdentity,
  replayed,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';

jest.mock('@/lib/interventions/GmCampaignArtifactUseDurable', () => ({
  readDurableCampaignArtifactUse: jest.fn(() => null),
}));

const ID = 'counted';
const SESSION = 'match-counted';
const WRECK = 50_000;

let hostBearer: Awaited<ReturnType<typeof bearerOf>>;

/** The players win: one enemy is a wreck and `unit-0` comes home damaged. */
function wonBattle(matchId: string): ICombatOutcome {
  const unit = (unitId: string, side: GameSide, status: UnitFinalStatus) => ({
    unitId,
    side,
    destroyed: status === UnitFinalStatus.Destroyed,
    finalStatus: status,
    armorRemaining: { CT: 1 },
    internalsRemaining: { CT: 1 },
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: {},
    pilotState: {
      conscious: true,
      wounds: 0,
      killed: false,
      finalStatus: PilotFinalStatus.Active,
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
      winner: GameSide.Player,
      reason: 'destruction',
      turnCount: 4,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [
      unit('unit-0', GameSide.Player, UnitFinalStatus.Damaged),
      unit('enemy', GameSide.Opponent, UnitFinalStatus.Destroyed),
    ],
    capturedAt: '2026-12-24T12:00:00.000Z',
  };
}

function record(): SerializedCampaign {
  const stored = readCampaign(ID);
  if (stored.kind !== 'ok') throw new Error(stored.kind);
  return stored.record;
}

/** The host's save of `base` with these battles counted. */
function countingPut(
  battles: readonly ICombatOutcome[],
  {
    base = record(),
    kept = battles,
    day,
    signedIn = true,
  }: {
    base?: SerializedCampaign;
    kept?: readonly ICombatOutcome[];
    day?: string;
    signedIn?: boolean;
  } = {},
): ReturnType<typeof callId> {
  const { body } = base;
  return callId(
    'PUT',
    ID,
    {
      envelope: {
        ...base,
        version: base.version + 1,
        body: {
          ...body,
          currentDate: day ?? body.currentDate,
          coopSession: createHostCoopSession('ABC234', SESSION),
          pendingBattleOutcomes: [],
          processedBattleIds: [
            ...(body.processedBattleIds ?? []),
            ...battles.map(({ matchId }) => matchId),
          ],
          recentlyAppliedOutcomes: [
            ...(body.recentlyAppliedOutcomes ?? []),
            ...kept.map((one) => ({ ...one, appliedOn: body.currentDate })),
          ],
        },
      },
      baseVersion: base.version,
    },
    signedIn ? hostBearer.wire : undefined,
  );
}

function openSession(): Promise<ICampaignHostRegistryEntry> {
  return getCampaignHostRegistry().register(SESSION, {
    campaignId: ID,
    hostPlayerId: hostBearer.playerId,
    roomCode: 'ABC234',
    state: authoritativeStateFromSerializedCampaign(record()),
  });
}

/** What a page from before this change sends when a battle ends. */
function sendFromOlderPage(
  { host }: ICampaignHostRegistryEntry,
  outcome: ICombatOutcome,
) {
  return reconcileCoopBattle(
    host,
    deriveCoopBattleConsequences({
      outcome,
      campaign: { id: ID, rngSeed: record().body.rngSeed },
      missions: new Map(record().body.missions),
      missionPayout: 0,
      designations: {},
    }),
  );
}

const receipts = () =>
  getSQLiteService()
    .getDatabase()
    .prepare('SELECT outcome_id FROM campaign_combat_outcome_inbox')
    .pluck()
    .all();
const loggedPool = async () => (await replayed(ID)).salvagePool;

useTempCampaignDatabase('save-counts-battle-');
beforeAll(async () => {
  hostBearer = await bearerOf(await mintIdentity('counting-host'));
});
beforeEach(() => {
  jest.mocked(readDurableCampaignArtifactUse).mockReturnValue(null);
});
afterEach(() => _resetCampaignHostRegistry());

describe('a campaign with a shared log', () => {
  beforeEach(async () => {
    await createJournalNative(ID);
  });

  it('takes the salvage with the save, with no live session at all', async () => {
    expect(await countingPut([wonBattle('m-1')])).toMatchObject({
      status: 200,
    });

    expect(await loggedPool()).toBe(WRECK);
    expect(receipts()).toEqual(['m-1']);
    // The saved record says how the units are now, not the battle.
    expect((await replayed(ID)).rosterUnits['unit-0']?.status).toBe(
      'operational',
    );
  });

  it('tells the players in the session, and leaves the host at the log', async () => {
    const entry = await openSession();
    const heard: string[] = [];
    entry.host.subscribe(({ type }) => heard.push(type));

    expect((await countingPut([wonBattle('m-1')])).status).toBe(200);

    expect(heard).toEqual([
      'SalvageAllocated',
      'RosterUnitChanged',
      'BattleResultRecorded',
      'CampaignSnapshotPublished',
    ]);
    expect(entry.host.getState()).toEqual(await replayed(ID));
    expect(entry.host.getState().salvagePool).toBe(WRECK);
  });

  it('counts the salvage once when the answer is lost and the host saves again', async () => {
    const base = record();
    expect((await countingPut([wonBattle('m-1')])).status).toBe(200);
    const after = record();

    expect((await countingPut([wonBattle('m-1')], { base })).status).toBe(409);
    expect((await countingPut([])).status).toBe(200);

    expect(await loggedPool()).toBe(WRECK);
    expect(record().body.finances.balance).toBe(after.body.finances.balance);
  });

  it('keeps nothing of a save that failed, and counts the battle once after a reload', async () => {
    const before = record();
    const pool = await loggedPool();
    const db = getSQLiteService().getDatabase();
    // The receipt is written last, behind the row and the log.
    db.exec(`CREATE TRIGGER no_receipt
      BEFORE INSERT ON campaign_combat_outcome_inbox
      BEGIN SELECT RAISE(ABORT, 'the disk is busy'); END`);
    try {
      expect((await countingPut([wonBattle('m-1')])).status).toBe(500);
    } finally {
      db.exec('DROP TRIGGER no_receipt');
    }
    expect(record()).toEqual(before);
    expect(await loggedPool()).toBe(pool);

    expect((await countingPut([wonBattle('m-1')])).status).toBe(200);
    expect(await loggedPool()).toBe(WRECK);
    expect(receipts()).toEqual(['m-1']);
  });

  it('counts once when two tabs of the host both count the battle', async () => {
    const otherTab = record();
    expect((await countingPut([wonBattle('m-1')])).status).toBe(200);
    expect(
      (await countingPut([wonBattle('m-1')], { base: otherTab })).status,
    ).toBe(409);
    // The other tab saves its own copy, the battle in it, over the new version.
    const overtaken = { ...otherTab, version: record().version };
    expect(
      (await countingPut([wonBattle('m-1')], { base: overtaken })).status,
    ).toBe(200);

    expect(await loggedPool()).toBe(WRECK);
    expect(receipts()).toEqual(['m-1']);
  });

  it('takes a battle counted by the day the host ran without a connection', async () => {
    const day = new Date(record().body.currentDate);
    day.setUTCDate(day.getUTCDate() + 1);

    const save = await countingPut([wonBattle('m-1')], {
      day: day.toISOString(),
    });

    expect(save.status).toBe(200);
    expect(await loggedPool()).toBe(WRECK);
    expect(eventTypes(ID).slice(-5)).toEqual([
      'SalvageAllocated',
      'RosterUnitChanged',
      'BattleResultRecorded',
      'CampaignSnapshotPublished',
      'CampaignDayAdvanced',
    ]);
  });

  it('adds up two battles in one save', async () => {
    await countingPut([wonBattle('m-1'), wonBattle('m-2')]);
    expect(await loggedPool()).toBe(2 * WRECK);
    expect(receipts()).toEqual(['m-1', 'm-2']);
  });

  it.each(['before', 'after'])(
    'counts once when an older page sends the battle %s the save',
    async (when) => {
      const entry = await openSession();
      const battle = wonBattle('m-1');
      if (when === 'before')
        expect((await sendFromOlderPage(entry, battle)).ok).toBe(true);
      expect((await countingPut([battle])).status).toBe(200);
      if (when === 'after')
        expect((await sendFromOlderPage(entry, battle)).ok).toBe(true);

      expect(await loggedPool()).toBe(WRECK);
      expect(entry.host.getState().salvagePool).toBe(WRECK);
      expect(receipts()).toEqual(['m-1']);
    },
  );

  it("rolls the campaign's own dice for a wiped-out squad", async () => {
    const won = wonBattle('m-1');
    const [squad] = won.unitDeltas
      .filter(({ side }) => side === GameSide.Opponent)
      .map((delta) => ({ ...delta, internalsRemaining: { trooper_1: 0 } }));
    const isLost = (rngSeed: number) =>
      squadWreckIsLost(squad, 'm-1', { id: ID, rngSeed });
    // A seed that finds the wreck when the campaign without one loses it, or
    // the other way round: the seed has to reach the dice.
    const unseeded = squadWreckIsLost(squad, 'm-1', { id: ID });
    const rngSeed = [...Array(100).keys()].find(
      (seed) => isLost(seed) !== unseeded,
    );
    const base = record();

    await countingPut([{ ...won, unitDeltas: [squad] }], {
      base: { ...base, body: { ...base.body, rngSeed } },
    });

    expect(await loggedPool()).toBe(unseeded ? WRECK : 0);
  });

  it('counts a battle whose salvage was withdrawn, without the salvage', async () => {
    jest.mocked(readDurableCampaignArtifactUse).mockReturnValue({
      kind: 'invalidated-artifact',
    } as ReturnType<typeof readDurableCampaignArtifactUse>);
    expect((await countingPut([wonBattle('m-1')])).status).toBe(200);
    expect(record().body.processedBattleIds).toEqual(['m-1']);
    expect(await loggedPool()).toBe(0);
  });

  it('writes no receipt for a battle whose result the save does not hold', async () => {
    const save = await countingPut([wonBattle('m-1')], { kept: [] });
    expect(save.status).toBe(200);
    expect(receipts()).toEqual([]);
  });

  it('leaves battles counted by an earlier version as they are', async () => {
    const stored = record();
    getSQLiteService()
      .getDatabase()
      .prepare('UPDATE campaigns SET payload = ? WHERE id = ?')
      .run(
        JSON.stringify({
          ...stored,
          body: {
            ...stored.body,
            processedBattleIds: ['old'],
            recentlyAppliedOutcomes: [wonBattle('old')],
          },
        }),
        ID,
      );
    await countingPut([wonBattle('m-1')]);
    expect(await loggedPool()).toBe(WRECK);
    expect(receipts()).toEqual(['m-1']);
  });

  it('keeps the salvage right when a battle is corrected, again and again', async () => {
    const recount = async () => {
      const waiting = record().body.pendingBattleOutcomes ?? [];
      expect((await countingPut(waiting)).status).toBe(200);
    };
    const correct = async (matchId: string, winner: GameSide) => {
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'POST',
        query: { id: ID },
        headers: { authorization: `Bearer ${hostBearer.wire}` },
      });
      req.body = {
        matchId,
        baseVersion: record().version,
        reason: 'The last volley missed.',
        correction: { winner },
      };
      await correctionHandler(req, res);
      expect([res._getStatusCode(), res._getData()]).toMatchObject([
        200,
        expect.anything(),
      ]);
      await recount();
    };
    await countingPut([wonBattle('m-1'), wonBattle('m-2')]);

    await correct('m-1', GameSide.Opponent);
    expect(await loggedPool()).toBe(WRECK);
    await correct('m-1', GameSide.Player);
    expect(await loggedPool()).toBe(2 * WRECK);
    expect(receipts()).toEqual(['m-1', 'm-2']);
  });
});

describe('an old campaign whose saved row is its authority', () => {
  beforeEach(() => {
    const saved = saveCampaign(envelopeOf(disjointCampaign(ID), 1), 0);
    if (saved.kind !== 'ok') throw new Error(saved.kind);
  });

  it('shares the salvage once with the players in the session', async () => {
    const entry = await openSession();
    const base = record();

    expect((await countingPut([wonBattle('m-1')])).status).toBe(200);
    expect((await countingPut([wonBattle('m-1')], { base })).status).toBe(409);
    expect((await countingPut([])).status).toBe(200);

    expect(entry.host.getState().salvagePool).toBe(WRECK);
    expect(receipts()).toEqual(['m-1']);
  });

  it('refuses the save when the battle cannot be shared, and takes both on the next try', async () => {
    const entry = await openSession();
    const share = jest
      .spyOn(entry.host, 'commitCombatOutcomeConsequences')
      .mockRejectedValueOnce(new Error('the disk is busy'));

    expect((await countingPut([wonBattle('m-1')])).status).toBe(500);
    expect(record().body.processedBattleIds ?? []).toEqual([]);
    expect((await countingPut([wonBattle('m-1')])).status).toBe(200);

    expect(share).toHaveBeenCalledTimes(2);
    expect(entry.host.getState().salvagePool).toBe(WRECK);
  });

  describe('with a session the match store knows and nobody has opened', () => {
    beforeEach(async () => {
      _resetDefaultMatchStore();
      const at = '2026-12-24T00:00:00.000Z';
      await getDefaultMatchStore().createMatch({
        matchId: SESSION,
        hostPlayerId: hostBearer.playerId,
        playerIds: [hostBearer.playerId],
        sideAssignments: [],
        status: 'lobby',
        createdAt: at,
        updatedAt: at,
        roomCode: 'ABC234',
        config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
        coopCampaign: {
          campaignId: ID,
          state: authoritativeStateFromSerializedCampaign(record()),
          arbitrationMode: 'host-review',
        },
      });
    });
    afterEach(() => _resetDefaultMatchStore());

    // A host page without a sign-in for the session can save only while the
    // campaign does not count as being played.
    const save = async (battles: readonly ICombatOutcome[]) =>
      (await countingPut(battles, { signedIn: false })).status;
    const isPlayed = () => getCampaignHostRegistry().liveEntryFor(ID) !== null;

    it('lets the session go after sharing, and the salvage stays', async () => {
      expect(await save([wonBattle('m-1')])).toBe(200);
      expect(isPlayed()).toBe(false);
      expect(await save([])).toBe(200);

      const entry = await getCampaignHostRegistry().getOrCreate(SESSION);
      expect(entry?.host.getState().salvagePool).toBe(WRECK);
      expect(receipts()).toEqual(['m-1']);
    });

    it('lets the session go when the battle cannot be shared', async () => {
      jest.mocked(readDurableCampaignArtifactUse).mockImplementationOnce(() => {
        throw new Error('the disk is busy');
      });
      expect(await save([wonBattle('m-1')])).toBe(500);
      expect(isPlayed()).toBe(false);
      expect(await save([wonBattle('m-1')])).toBe(200);
      expect(receipts()).toEqual(['m-1']);
    });
  });
});
