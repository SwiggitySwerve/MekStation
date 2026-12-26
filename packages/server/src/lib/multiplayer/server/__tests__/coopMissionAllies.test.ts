/**
 * @jest-environment node
 *
 * The employer's units in a co-op mission: they come from the saved battle,
 * belong to no player, and the server plays them.
 */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import assert from 'node:assert/strict';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { newContractRules } from '@/lib/campaign/contracts/contractCompletion';
import { resolveCoopMissionEntry } from '@/lib/campaign/coop/coopMissionEntry';
import { matchUnitOwners } from '@/lib/multiplayer/unitCommand';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { MissionStatus } from '@/types/campaign/enums';
import { type IContract, createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { GameEventType, GameSide, GameStatus } from '@/types/gameplay';
import { createUnitDestroyedEvent } from '@/utils/gameplay/gameEvents';

import { missionRequest } from './coopMissionCreate.fixture';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from './coopMissionCreate.harness';
import {
  CREW_MATCH,
  CrewBattle,
  OWNERS,
  refusals,
  type ICrewOptions,
} from './coopUnitControl.test-helpers';
import { campaignBody, type Fixture, settle } from './settleCoopBattle.harness';

jest.mock('@/lib/p2p/matchLogStorage', () => {
  const actual = jest.requireActual<typeof import('@/lib/p2p/matchLogStorage')>(
    '@/lib/p2p/matchLogStorage',
  );
  return {
    ...actual,
    matchLogStorage: {
      ...actual.matchLogStorage,
      appendEvent: jest.fn(async () => undefined),
    },
  };
});

jest.setTimeout(120_000);

describe('a contract battle with two of the employer’s units', () => {
  let fixture: Fixture;
  beforeEach(async () => {
    fixture = await openRouteFixture({ campaignId: 'employer-allies' });
  });
  afterEach(() => fixture.close());

  /** Offers the battle, launches it, and returns the match as stored. */
  async function launch(
    allies: IContractBattle['allies'],
  ): Promise<{ readonly meta: IMatchMeta; readonly again: string }> {
    const contract = createContract({
      id: 'mission-1',
      name: 'Garrison',
      employerId: 'Davion',
      targetId: 'Kurita',
      status: MissionStatus.ACTIVE,
      startDate: '3025-07-01T12:00:00.000Z',
      endDate: '3025-10-01T12:00:00.000Z',
    });
    const battle: IContractBattle = {
      id: 'scn-1',
      forceId: 'force-host',
      role: CombatRole.FRONTLINE,
      enemy: 'Kurita',
      scenarioType: 'standup',
      conditions: {},
      strengthPercent: 50,
      offeredOn: '3025-07-04',
      dueOn: '3025-07-10',
      ...(allies && { allies }),
    };
    const stored = readCampaign(fixture.entry.campaignId);
    assert.ok(stored.kind === 'ok');
    const { record } = stored;
    const saved = saveCampaign(
      {
        ...record,
        body: {
          ...record.body,
          missions: record.body.missions.map(([id, mission]) => [
            id,
            id === contract.id
              ? {
                  ...contract,
                  ...newContractRules(contract, { useAtBScenarios: true }),
                  battles: [battle],
                }
              : mission,
          ]),
        },
      },
      record.version,
    );
    assert.equal(saved.kind, 'ok', JSON.stringify(saved));
    const request = missionRequest(fixture.entry);
    const body = {
      ...request,
      config: {
        ...request.config,
        scenarioId: battle.id,
        contractId: contract.id,
      },
    };
    const ids = [];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await post(body, fixture.host);
      assert.ok(response.status < 300, JSON.stringify(response.body));
      ids.push(MissionReplySchema.parse(response.body).matchId);
    }
    return {
      meta: await fixture.store.getMatchMeta(ids[0]),
      again: ids[1],
    };
  }

  const ALLIES = [
    { unitRef: 'griffin-grf-1n', name: 'Griffin GRF-1N' },
    { unitRef: 'griffin-grf-1n', name: 'Griffin GRF-1N' },
  ];

  it('adds them without an owner, and the enemy stays the same', async () => {
    const { meta, again } = await launch(ALLIES);
    // A launch sent twice finds the same match.
    expect(again).toBe(meta.matchId);
    const units = meta.unitBootstrap!;
    const sent = units.filter(({ playedBy }) => playedBy);
    expect(sent).toHaveLength(2);
    expect(new Set(sent.map(({ unitId }) => unitId)).size).toBe(2);
    for (const unit of sent) {
      expect(unit).toMatchObject({ unitRef: 'griffin-grf-1n', side: 'player' });
      expect(unit).not.toHaveProperty('ownerPlayerId');
    }
    const enemies = units
      .filter(({ side }) => side === 'opponent')
      .map(({ unitRef }) => unitRef);
    await fixture.close();
    fixture = await openRouteFixture({ campaignId: 'employer-allies' });
    const alone = (await launch(undefined)).meta.unitBootstrap!;
    expect(alone.filter(({ playedBy }) => playedBy)).toEqual([]);
    expect(
      alone
        .filter(({ side }) => side === 'opponent')
        .map(({ unitRef }) => unitRef),
    ).toEqual(enemies);
  });

  it('counts the battle without putting them on the roster', async () => {
    const { meta } = await launch(ALLIES);
    const before = campaignBody(fixture).rosterProjection!;
    await settle(fixture, meta.matchId);
    const after = campaignBody(fixture);
    expect(after.processedBattleIds).toEqual([meta.matchId]);
    expect(after.rosterProjection!.units.map(({ unitId }) => unitId)).toEqual(
      before.units.map(({ unitId }) => unitId),
    );
    const sent = meta.unitBootstrap!.filter(({ playedBy }) => playedBy);
    for (const { unitId } of sent)
      expect(after.unitCombatStates).not.toHaveProperty([unitId]);

    const events = await fixture.store.getEvents(meta.matchId);
    const lost = sent.filter(({ unitId }) =>
      events.some(
        ({ type, payload }) =>
          type === GameEventType.UnitDestroyed &&
          (payload as { unitId?: string }).unitId === unitId,
      ),
    ).length;
    const contract = after.missions.find(([id]) => id === 'mission-1')?.[1];
    const [battle] = (contract as unknown as IContract).battles!;
    expect(battle.matchId).toBe(meta.matchId);
    expect(battle.alliesLost ?? 0).toBe(lost);
  });
});

/** A battle of three players beside one unit of the employer, `lent`. */
const openWithLent = (options: Omit<ICrewOptions, 'meta'>) =>
  CrewBattle.open({
    ...options,
    meta: (meta) => ({
      ...meta,
      unitBootstrap: [
        ...meta.unitBootstrap!,
        {
          ...meta.unitBootstrap![0],
          unitId: 'lent',
          ownerPlayerId: undefined,
          playedBy: 'computer',
          startHex: { q: -5, r: 2 },
        },
      ],
    }),
  });

it.each([
  ['with every page open', []],
  ['with the guests’ pages closed', ['guest', 'ally']],
])(
  'ends by itself once only the employer’s unit is left, %s',
  async (_name, closed) => {
    const battle = await openWithLent({ mapRadius: 6, turnLimit: 3 });
    try {
      await battle.nextPhase('host');
      // They fall when everybody has had a turn, so the host can end the phase.
      await battle.passUntil(() => battle.activeUnitId === null);
      for (const unitId of Object.keys(OWNERS))
        await battle.record((game, sequence) =>
          createUnitDestroyedEvent(
            game.id,
            sequence,
            game.currentState.turn,
            game.currentState.phase,
            unitId,
            'damage',
          ),
        );
      expect(battle.state.units['lent'].destroyed).toBe(false);
      expect(battle.state.status).toBe(GameStatus.Active);

      for (const player of closed) await battle.drop(player);
      if (closed.length === 0) {
        const answer = await battle.order('host', { kind: 'AdvancePhase' });
        expect(refusals(answer)).toEqual([]);
      }
      await battle.host.whenIdle();

      expect(battle.state.status).toBe(GameStatus.Completed);
      expect(await battle.ended()).toBe(true);
    } finally {
      await battle.dispose();
    }
  },
);

describe.each([true, false])('in the battle, journal=%s', (authority) => {
  let battle: CrewBattle;
  beforeEach(async () => {
    battle = await openWithLent({ authority });
  });
  afterEach(() => battle.dispose());

  const moves = async () =>
    (await battle.store.getEvents(CREW_MATCH)).filter(
      ({ type, payload }) =>
        type === GameEventType.MovementDeclared &&
        (payload as { unitId?: string }).unitId === 'lent',
    ).length;

  it('is moved by the server and never waits for a player', async () => {
    expect(battle.state.units['lent'].side).toBe(GameSide.Player);
    await battle.untilActive('unit-host');
    // Everybody passes; whoever is active is never the employer's unit.
    for (let phase = 0; phase < 6; phase += 1) {
      expect(battle.activeUnitId).not.toBe('lent');
      await battle.nextPhase('host');
    }
    expect(await moves()).toBeGreaterThan(0);
    const played = await moves();
    await battle.restart();
    for (const player of ['host', 'guest', 'ally']) await battle.join(player);
    // No further than its next move: its fire may then win the battle.
    for (let phase = 0; phase < 6 && (await moves()) === played; phase += 1)
      await battle.nextPhase('host');
    expect(await moves()).toBeGreaterThan(played);
  });

  it('takes orders from no player, the host included', async () => {
    await battle.untilActive('unit-host');
    const before = await battle.store.getEvents(CREW_MATCH);
    for (const player of ['host', 'guest'])
      expect(refusals(await battle.pass(player, 'lent'))).toHaveLength(1);
    expect(await battle.store.getEvents(CREW_MATCH)).toEqual(before);
  });

  it('is named as the computer’s to everyone who opens the mission', async () => {
    const meta = await battle.store.getMatchMeta(CREW_MATCH);
    const { campaignId, missionId, sessionId } = meta.coopMission!;
    const entry = resolveCoopMissionEntry(JSON.parse(JSON.stringify(meta)), {
      matchId: CREW_MATCH,
      campaignId,
      missionId,
      sessionId,
      playerId: 'guest',
    });
    assert.ok(entry.kind === 'tactical');
    expect(entry.unitOwners?.get('lent')).toBeNull();
    // The server reads the same owners.
    expect(matchUnitOwners(meta, [])).toEqual(entry.unitOwners);
    const { units } = battle.host.getSessionForTests();
    expect(units.find(({ id }) => id === 'lent')?.playedBy).toBe('computer');
  });
});
