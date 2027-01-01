import assert from 'node:assert/strict';

import { battleConditions } from '@/constants/scenario/battleConditions';
import { opponentCanFight } from '@/lib/campaign/battle/opponentCanFight';
import * as selector from '@/lib/campaign/encounter/battleOpponents';
import { MatchStoreSequenceCollisionError } from '@/lib/multiplayer/server/IMatchStore';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import {
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
} from '@/types/gameplay/GameSessionInterfaces';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { getCampaignHostRegistry } from '../CampaignHostRegistry';
import { createCoopMissionMatch } from '../coopMissionCreate';
import { CryptoDiceRoller } from '../CryptoDiceRoller';
import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { getMatchHostRegistry, MatchHostRegistry } from '../MatchHostRegistry';
import { digestCommandPostState } from '../ServerMatchHostDecision';
import {
  acceptFixtureParticipation,
  expectedOpponents,
  loadOpponentTables,
  missionRequest,
  opponentAssertion,
} from './coopMissionCreate.fixture';
import {
  MissionMetaSchema,
  MissionReplySchema,
  openRouteFixture,
  post,
} from './coopMissionCreate.harness';

jest.mock('@/lib/campaign/encounter/battleOpponents', () => ({
  __esModule: true,
  ...jest.requireActual<
    typeof import('@/lib/campaign/encounter/battleOpponents')
  >('@/lib/campaign/encounter/battleOpponents'),
}));

beforeAll(loadOpponentTables);

describe('co-op mission create through real auth, SQLite and combat hosts', () => {
  let fixture: Awaited<ReturnType<typeof openRouteFixture>>;

  beforeEach(async () => {
    fixture = await openRouteFixture();
  });
  afterEach(async () => {
    await fixture.close();
    jest.restoreAllMocks();
  });

  it('retries a real lobby-code collision through POST without changing the code owner', async () => {
    const insert = fixture.store.createMatch.bind(fixture.store);
    const create = jest
      .spyOn(fixture.store, 'createMatch')
      .mockImplementationOnce(async (meta) => {
        // Another allocation wins after the route has selected its first code.
        await insert({ ...meta, matchId: 'collision-owner' });
        return insert(meta);
      });
    const response = await post(
      { layout: '1v1', config: { mapRadius: 4, turnLimit: 5 } },
      fixture.host,
    );
    expect(response.status).toBe(201);
    expect(create).toHaveBeenCalledTimes(2);
    const first = create.mock.calls[0]?.[0];
    const second = create.mock.calls[1]?.[0];
    assert.ok(first && second);
    expect(second).toEqual({ ...first, roomCode: expect.any(String) });
    expect(second.roomCode).not.toBe(first.roomCode);
    expect(response.body).toMatchObject({
      matchId: second.matchId,
      roomCode: second.roomCode,
    });
    expect(
      (await fixture.store.getMatchByRoomCode(first.roomCode ?? ''))?.matchId,
    ).toBe('collision-owner');
    expect(
      (await fixture.store.getMatchByRoomCode(second.roomCode ?? ''))?.matchId,
    ).toBe(second.matchId);
  });

  it('creates an owner-bound combat match when both contributors deployed', async () => {
    // Given
    const before = fixture.census();
    // When
    const response = await post(fixture.request, fixture.host);
    // Then
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const created = MissionReplySchema.parse(response.body);
    expect(created.matchId).toBe(created.missionMatchId);
    expect(created.matchId).not.toBe(fixture.entry.matchId);
    expect(created.meta.coopMission).toMatchObject({
      campaignId: fixture.entry.campaignId,
      sessionId: fixture.entry.matchId,
      missionId: 'mission-1',
      acceptedHead: fixture.request.coopCampaign.expectedHead,
    });
    expect(created.meta.unitBootstrap).toEqual([
      {
        unitId: 'unit-host',
        unitRef: 'atlas-as7-d',
        side: 'player',
        ownerPlayerId: fixture.host.playerId,
      },
      {
        unitId: 'unit-guest',
        unitRef: 'marauder-mad-3r',
        side: 'player',
        ownerPlayerId: fixture.guest.playerId,
      },
      ...expectedOpponents(fixture.entry.campaignId, 'mission-1'),
    ]);
    const stored = await fixture.store.getMatchMeta(created.matchId);
    expect(MissionMetaSchema.parse(stored)).toEqual(created.meta);
    expect(stored.coopCampaign).toBeUndefined();
    expect(created.meta.status).toBe('active');
    expect(fixture.census().matches).toBe(before.matches + 1);
    const host = getMatchHostRegistry().get(created.matchId);
    assert.ok(host);
    expect(host.isClosed()).toBe(false);
    expect(getMatchHostRegistry().size()).toBe(1);
    expect(getCampaignHostRegistry().get(created.matchId)).toBeNull();
    const events = await fixture.store.getEvents(created.matchId);
    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining([
        GameEventType.GameCreated,
        GameEventType.GameStarted,
      ]),
    );
    expect(events).toEqual(host.getSessionForTests().events);
  });

  async function loadTroopFixture(): Promise<string> {
    const campaignId = Array.from(
      { length: 200 },
      (_, n) => `troops-${n}`,
    ).find((id) =>
      expectedOpponents(id, 'mission-1').some(({ startAboard }) => startAboard),
    );
    assert.ok(campaignId);
    await fixture.close();
    fixture = await openRouteFixture({ campaignId });
    return campaignId;
  }

  it('starts the troops of an enemy vehicle inside it', async () => {
    const campaignId = await loadTroopFixture();
    const response = await post(fixture.request, fixture.host);
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const { matchId } = MissionReplySchema.parse(response.body);
    const host = getMatchHostRegistry().get(matchId);
    assert.ok(host);
    const { units, currentState } = host.getSessionForTests();
    const troops = expectedOpponents(campaignId, 'mission-1').filter(
      ({ startAboard }) => startAboard,
    );
    for (const { unitId, startAboard } of troops) {
      expect(units.find(({ id }) => id === unitId)?.aboard?.carrierId).toBe(
        startAboard,
      );
      expect(currentState.passengers).toHaveProperty([unitId]);
    }
  });

  it('meets nobody who needs air in a vacuum', async () => {
    const fights = opponentCanFight({ atmosphere: 'vacuum' })!;
    // A campaign that would meet such an enemy in ordinary air.
    const campaignId = Array.from(
      { length: 50 },
      (_, n) => `airless-${n}`,
    ).find(
      (id) =>
        !expectedOpponents(id, 'mission-1').every(({ unitRef }) =>
          fights(unitRef),
        ),
    );
    assert.ok(campaignId);
    await fixture.close();
    fixture = await openRouteFixture({ campaignId });
    const response = await post(
      {
        ...fixture.request,
        config: {
          ...fixture.request.config,
          environmentalConditions: battleConditions({ atmosphere: 'vacuum' }),
        },
      },
      fixture.host,
    );
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const opponents = MissionReplySchema.parse(
      response.body,
    ).meta.unitBootstrap.filter(({ side }) => side === 'opponent');
    expect(opponents.length).toBeGreaterThan(0);
    expect(opponents.every(({ unitRef }) => fights(unitRef))).toBe(true);
  });

  it('names the players in the record of the battle', async () => {
    const players = getDefaultPlayerStore();
    for (const [{ playerId }, displayName] of [
      [fixture.host, 'Robin'],
      // Signed in without a name, so the profile carries the id.
      [fixture.guest, fixture.guest.playerId],
    ] as const) {
      await players.getOrCreatePlayer({
        playerId,
        publicKey: 'key',
        displayName,
      });
      await players.updateProfile(playerId, { displayName });
    }

    const response = await post(fixture.request, fixture.host);

    const { matchId } = MissionReplySchema.parse(response.body);
    const check = fixture.store.checkMatchRecord(matchId);
    assert.ok(check.kind === 'intact');
    expect(check.header.players).toEqual([
      {
        playerId: fixture.host.playerId,
        displayName: 'Robin',
        side: 'player',
        unitIds: ['unit-host'],
      },
      {
        playerId: fixture.guest.playerId,
        side: 'player',
        unitIds: ['unit-guest'],
      },
    ]);
  });

  it('excludes a command-HQ contribution from the combat bootstrap', async () => {
    // Given
    await acceptFixtureParticipation(
      fixture.entry,
      fixture.contributors.map((contributor) => ({
        ...contributor,
        choice:
          contributor.playerId === fixture.guest.playerId
            ? 'command-hq'
            : 'deploy',
      })),
      'mission-2',
    );
    const mission = missionRequest(fixture.entry, 'mission-2');
    const request = {
      ...mission,
      coopCampaign: {
        ...mission.coopCampaign,
        contributions: fixture.entry
          .getParticipationRecords('mission-2')
          .map((record) => ({
            forceId: record.force?.id ?? '',
            choice: record.choice,
            unitIds: [...(record.force?.unitIds ?? [])],
          })),
      },
      unitBootstrap: mission.unitBootstrap.filter(
        (unit) => unit.unitId !== 'unit-guest',
      ),
    };
    // When
    const response = await post(request, fixture.host);
    // Then
    expect(response.status).toBe(201);
    expect(
      MissionReplySchema.parse(response.body).meta.unitBootstrap.map(
        (unit) => ({
          id: unit.unitId,
          owner: unit.ownerPlayerId,
        }),
      ),
    ).toEqual([
      { id: 'unit-host', owner: fixture.host.playerId },
      ...expectedOpponents(fixture.entry.campaignId, 'mission-2', [
        'atlas-as7-d',
      ]).map((unit) => ({ id: unit.unitId, owner: undefined })),
    ]);
  });

  it('retains opening events and owners in the memory store', async () => {
    // Given
    const created = MissionReplySchema.parse(
      (await post(fixture.request, fixture.host)).body,
    );
    const meta = await fixture.store.getMatchMeta(created.matchId);
    expect(meta.status).toBe('active');
    expect(meta.roomCode).toBeUndefined();
    const events = await fixture.store.getEvents(created.matchId);
    const memory = new InMemoryMatchStore({ quiet: true });
    // When
    await memory.createMatch(meta, events);
    // Then
    expect(await memory.getEvents(meta.matchId)).toEqual(events);
    expect(await memory.getMatchMeta(meta.matchId)).toEqual(meta);
  });

  it('leaves no memory-store match when opening event sequences collide', async () => {
    // Given
    const created = MissionReplySchema.parse(
      (await post(fixture.request, fixture.host)).body,
    );
    const meta = await fixture.store.getMatchMeta(created.matchId);
    const [opening] = await fixture.store.getEvents(created.matchId);
    assert.ok(opening);
    const memory = new InMemoryMatchStore({ quiet: true });
    // When
    const creation = memory.createMatch(meta, [opening, opening]);
    // Then
    await expect(creation).rejects.toBeInstanceOf(
      MatchStoreSequenceCollisionError,
    );
    expect(await memory.listMatches()).toEqual([]);
  });

  it('ignores client player and side assignments when deriving mission owners', async () => {
    // Given
    const request = {
      ...fixture.request,
      playerIds: ['forged-player'],
      sideAssignments: [{ playerId: 'forged-player', side: 'opponent' }],
    };
    // When
    const response = await post(request, fixture.host);
    // Then
    expect(response.status).toBe(201);
    const { meta } = MissionReplySchema.parse(response.body);
    expect(meta.playerIds.slice().sort()).toEqual(
      [fixture.host.playerId, fixture.guest.playerId].sort(),
    );
    expect(meta.unitBootstrap.map((unit) => unit.ownerPlayerId)).toEqual([
      fixture.host.playerId,
      fixture.guest.playerId,
      undefined,
      undefined,
    ]);
  });

  /**
   * Test-only: name the host's private entropy for one command. The source
   * stays the real CryptoDiceRoller and the real initiative rules read it;
   * the spy is restored before any later command or recovered host rolls.
   */
  async function withHostDice<T>(
    faces: readonly number[],
    run: () => Promise<T>,
  ): Promise<T> {
    let next = 0;
    const dice = jest
      .spyOn(CryptoDiceRoller.prototype, 'd6')
      .mockImplementation(() => faces[next++ % faces.length]);
    try {
      return await run();
    } finally {
      dice.mockRestore();
    }
  }

  // Player 2d6 then opponent 2d6; the totals decide the winning side.
  it.each([
    { winner: GameSide.Player, faces: [6, 6, 1, 1] },
    { winner: GameSide.Opponent, faces: [1, 1, 6, 6] },
  ])(
    'advances player -> server opponent -> next player in a player-only route-created match when $winner wins initiative',
    async ({ winner, faces }) => {
      // Exercise a roster with server-assigned passengers on retry.
      if (winner === GameSide.Player) await loadTroopFixture();
      const response = await post(fixture.request, fixture.host);
      assert.equal(response.status, 201, JSON.stringify(response.body));
      const created = MissionReplySchema.parse(response.body);
      const combat = getMatchHostRegistry().get(created.matchId);
      assert.ok(combat);
      fixture.entry.syncSession.noteGmConnected();
      const socket = () => ({
        readyState: 1,
        send: (_data: string) => undefined,
        close: () => undefined,
      });
      await combat.admitSocket(socket(), fixture.host.playerId);
      await combat.admitSocket(socket(), fixture.guest.playerId);
      const command = (
        playerId: string,
        intentId: string,
        intent: Parameters<typeof combat.handleIntent>[0]['intent'],
      ) =>
        combat.handleIntent(
          {
            kind: 'Intent',
            matchId: created.matchId,
            ts: new Date().toISOString(),
            playerId,
            intentId,
            intent,
          },
          'route-connection',
          playerId,
        );
      const rolled = await withHostDice(faces, () =>
        command(fixture.host.playerId, 'route-start', { kind: 'AdvancePhase' }),
      );
      expect(rolled.filter((frame) => frame.kind === 'Error')).toEqual([]);
      // Release 4 stops after the roll until the initiative winner chooses the
      // order. A human winner chooses through its own command; an automated
      // winner is the real server opponent, which has already chosen.
      const rolledState = combat.getSessionForTests().currentState;
      expect(rolledState.sequencedTurns).toBe(true);
      expect(rolledState.initiativeWinner).toBe(winner);
      expect(pendingInitiativeWinner(combat.getSessionForTests())).toBe(
        winner === GameSide.Player ? GameSide.Player : null,
      );
      if (winner === GameSide.Player) {
        const chosen = await command(fixture.guest.playerId, 'route-order', {
          kind: 'AdvancePhase',
          firstMover: GameSide.Player,
        });
        expect(chosen.filter((frame) => frame.kind === 'Error')).toEqual([]);
      }
      const choice = await fixture.store.getLastCommandReceipt(created.matchId);
      assert.ok(choice);
      if (winner === GameSide.Player) {
        expect(choice.actorId).toBe(fixture.guest.playerId);
        expect(choice.commandId).toBe('route-order');
      } else {
        expect(choice.actorId).toBe('server:coop-opponent');
        expect(choice.commandId.startsWith('coop-ai:')).toBe(true);
      }
      // The durable event is stamped with the command id for either actor.
      // A live human command carries this stamp only on the persisted copy.
      const order = (await fixture.store.getEvents(created.matchId)).filter(
        (event) => event.type === GameEventType.InitiativeOrderSet,
      );
      expect(order.map((event) => event.payload)).toEqual([
        {
          intentId: choice.commandId,
          winner,
          firstMover: GameSide.Player,
          secondMover: GameSide.Opponent,
        },
      ]);
      const before = combat.getSessionForTests().currentState;
      expect(before.phase).toBe(GamePhase.Movement);
      expect(before.firstMover).toBe(GameSide.Player);
      const player = before.units['unit-host'];
      assert.ok(player);
      // When: the real serialized host owns and awaits its command lifecycle.
      const frames = await command(fixture.host.playerId, 'route-player-move', {
        kind: 'Move',
        unitId: player.id,
        to: player.position,
        facing: player.facing,
        movementType: 'stationary',
      });
      // Then: AI command identity and engine activation are durable, not browser grants.
      expect(frames.filter((frame) => frame.kind === 'Error')).toEqual([]);
      const receipt = await fixture.store.getLastCommandReceipt(
        created.matchId,
      );
      expect(receipt?.actorId).toBe('server:coop-opponent');
      expect(receipt?.commandId.startsWith('coop-ai:')).toBe(true);
      const after = combat.getSessionForTests().currentState;
      expect(after.units['unit-host'].lockState).toBe(LockState.Locked);
      expect(after.units['unit-guest'].lockState).toBe(LockState.Pending);
      expect(after.activationIndex).toBe(before.activationIndex + 2);
      const guest = after.units['unit-guest'];
      expect(
        (
          await command(fixture.guest.playerId, 'route-next-player', {
            kind: 'Move',
            unitId: guest.id,
            to: guest.position,
            facing: guest.facing,
            movementType: 'stationary',
          })
        ).filter((frame) => frame.kind === 'Error'),
      ).toEqual([]);
      const events = await fixture.store.getEvents(created.matchId);
      expect(
        digestCommandPostState(foldMatchSession(created.matchId, events)),
      ).toBe(digestCommandPostState(combat.getSessionForTests()));
      const metadata = await fixture.store.getMatchMeta(created.matchId);
      const lastReceipt = await fixture.store.getLastCommandReceipt(
        created.matchId,
      );
      // A crash drops transports without executing graceful durable completion.
      const durableClose = jest
        .spyOn(fixture.store, 'closeMatch')
        .mockResolvedValue(undefined);
      await combat.closeMatch();
      durableClose.mockRestore();
      const selected = jest
        .spyOn(selector, 'selectBattleOpponents')
        .mockImplementation(() => {
          throw new Error('retry reselected opponents');
        });
      const retry = await post(
        {
          ...fixture.request,
          unitBootstrap: [
            ...fixture.request.unitBootstrap,
            ...(metadata.unitBootstrap ?? [])
              .filter((unit) => unit.side === 'opponent')
              .map(opponentAssertion),
          ],
        },
        fixture.host,
      );
      assert.equal(retry.status, 201, JSON.stringify(retry.body));
      const recovered = getMatchHostRegistry().get(created.matchId);
      assert.ok(recovered);
      expect(recovered).not.toBe(combat);
      expect(selected).not.toHaveBeenCalled();
      expect(await fixture.store.getMatchMeta(created.matchId)).toEqual(
        metadata,
      );
      expect(await fixture.store.getEvents(created.matchId)).toEqual(events);
      expect(
        await fixture.store.getLastCommandReceipt(created.matchId),
      ).toEqual(lastReceipt);
      expect(digestCommandPostState(recovered.getSessionForTests())).toBe(
        digestCommandPostState(foldMatchSession(created.matchId, events)),
      );
    },
  );

  it('normalizes exact and omitted assertions without mutating caller parameters', async () => {
    // Given
    const original = JSON.stringify(fixture.request);
    const asserted = {
      ...fixture.request,
      unitBootstrap: [
        ...fixture.request.unitBootstrap,
        ...expectedOpponents(fixture.entry.campaignId, 'mission-1').map(
          opponentAssertion,
        ),
      ],
    };
    const created = await createCoopMissionMatch(
      asserted,
      fixture.host.playerId,
    );
    const before = fixture.census();
    const selected = jest
      .spyOn(selector, 'selectBattleOpponents')
      .mockImplementation(() => {
        throw new Error('stored retry selected');
      });
    // When
    const retry = await createCoopMissionMatch(
      fixture.request,
      fixture.host.playerId,
    );
    // Then
    expect(retry).toEqual(created);
    expect(JSON.stringify(fixture.request)).toBe(original);
    expect(
      asserted.unitBootstrap.every((unit) => !('ownerPlayerId' in unit)),
    ).toBe(true);
    expect(selected).not.toHaveBeenCalled();
    expect(fixture.census()).toEqual(before);
  });

  it.each([false, true])(
    'validates a durable race winner when divergent=%s',
    async (divergent) => {
      // Given: a real durable handle commits before the simulated uniqueness race.
      const create = fixture.store.createMatch;
      const recovery = jest.spyOn(getMatchHostRegistry(), 'getOrCreate');
      jest
        .spyOn(fixture.store, 'createMatch')
        .mockImplementation(async (meta, opening) => {
          const winner = divergent
            ? {
                ...meta,
                unitBootstrap: meta.unitBootstrap?.map((unit) =>
                  unit.side === 'opponent'
                    ? {
                        ...unit,
                        unitRef:
                          'locust-lct-1v' === unit.unitRef
                            ? 'atlas-as7-d'
                            : 'locust-lct-1v',
                      }
                    : unit,
                ),
              }
            : meta;
          await create(winner, opening);
          throw new Error('injected durable winner');
        });
      // When
      const response = await post(fixture.request, fixture.host);
      // Then
      expect(response.status).toBe(divergent ? 409 : 201);
      expect(
        (await fixture.store.listMatches()).filter((meta) => meta.coopMission),
      ).toHaveLength(1);
      if (divergent) expect(recovery).not.toHaveBeenCalled();
    },
  );

  it('returns the stored identity without appending when the campaign advanced', async () => {
    // Given
    const first = await post(fixture.request, fixture.host);
    expect(first.status).toBe(201);
    const created = MissionReplySchema.parse(first.body);
    const advanced = await fixture.entry.host.applyHostIntent({
      kind: 'AdvanceDay',
      campaignId: fixture.entry.campaignId,
      intentId: 'advance-after-create',
      payload: { days: 1 },
    });
    expect(advanced.ok).toBe(true);
    const before = fixture.census();
    const events = await fixture.store.getEvents(created.matchId);
    // When
    const retry = await post(fixture.request, fixture.host);
    // Then
    expect([200, 201]).toContain(retry.status);
    expect(MissionReplySchema.parse(retry.body).missionMatchId).toBe(
      created.matchId,
    );
    expect(fixture.census()).toEqual(before);
    expect(await fixture.store.getEvents(created.matchId)).toEqual(events);
  });

  it('recovers the same owner map and combat kind through an independent durable handle', async () => {
    // Given
    const first = await post(fixture.request, fixture.host);
    expect(first.status).toBe(201);
    const created = MissionReplySchema.parse(first.body);
    const reopened = new DurableMatchStore({ path: fixture.matchPath });
    const registry = new MatchHostRegistry({ store: reopened });
    try {
      // When
      const recovery = await registry.recoverActiveMatches();
      // Then
      expect(recovery.failed).toBe(0);
      expect(registry.get(created.matchId)).not.toBeNull();
      expect(
        MissionMetaSchema.parse(await reopened.getMatchMeta(created.matchId)),
      ).toEqual(created.meta);
      expect(getCampaignHostRegistry().get(created.matchId)).toBeNull();
    } finally {
      await registry.closeMatch(created.matchId);
      reopened.close();
    }
  });

  it('refuses a second live host, then gives the same request a distinct room after the first ends', async () => {
    const original = fixture.entry.matchId;
    const registry = getCampaignHostRegistry();
    const before = fixture.census();
    expect(await post(fixture.vessel, fixture.host)).toMatchObject({
      status: 409,
      body: { code: 'CAMPAIGN_ALREADY_HOSTED' },
    });
    expect(fixture.census()).toEqual(before);
    expect(registry.get(original)).toBe(fixture.entry);
    expect(await registry.endSession(original)).toBe('ended');
    const response = await post(fixture.vessel, fixture.host);
    expect(response.status).toBe(201);
    const matches = await fixture.store.listMatches();
    expect(matches).toHaveLength(2);
    const replacement = matches.find((meta) => meta.matchId !== original);
    expect(replacement?.coopCampaign?.campaignId).toBe(
      fixture.entry.campaignId,
    );
    expect(response.body).toMatchObject({ matchId: replacement?.matchId });
    expect(registry.size()).toBe(1);
    expect(registry.get(original)).toBeNull();
    expect(registry.liveEntryFor(fixture.entry.campaignId)?.matchId).toBe(
      replacement?.matchId,
    );
    expect(getMatchHostRegistry().size()).toBe(0);
  });
});
