import Database from 'better-sqlite3';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { battleConditions } from '@/constants/scenario/battleConditions';
import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { stagedContract } from '@/lib/campaign/contracts/__tests__/contractCompletion.fixtures';
import { COOP_MISSION_UNIT_LIMIT } from '@/lib/campaign/coop/missionPlaces';
import * as selector from '@/lib/campaign/encounter/battleOpponents';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { revokeCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { bindNewSoloOwner } from '@/services/campaignPersistence/SoloCampaignStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { getCampaignHostRegistry } from '../CampaignHostRegistry';
import { getMatchHostRegistry } from '../MatchHostRegistry';
import {
  acceptFixtureParticipation,
  reviewFixtureRules,
  archiveRouteFixture,
  expectedOpponents,
  FIXTURE_AT,
  fixtureIdentity,
  loadOpponentTables,
  missionRequest,
  opponentAssertion,
  seedCoopCampaign,
  vesselRequest,
} from './coopMissionCreate.fixture';
import {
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

describe('co-op mission create refusals leave durable state unchanged', () => {
  let fixture: Awaited<ReturnType<typeof openRouteFixture>>;

  beforeEach(async () => {
    fixture = await openRouteFixture();
  });
  afterEach(async () => {
    archiveRouteFixture(fixture.root);
    await fixture.close();
    jest.restoreAllMocks();
  });

  it('refuses a typed flag and rejects a stored selection that conflicts with the verified journal', async () => {
    const before = fixture.census();
    const request = fixture.request;
    const forged = await post(
      {
        ...request,
        config: {
          ...request.config,
          optionalRules: ['ranged_penalty_per_wound:0'],
        },
      },
      fixture.host,
    );
    expect(forged).toMatchObject({
      status: 409,
      body: { code: 'COOP_MISSION_HOUSE_RULES_UNSUPPORTED' },
    });
    expect(fixture.census()).toEqual(before);
    expect(getMatchHostRegistry().size()).toBe(0);
    const db = getSQLiteService().getDatabase();
    const selection = {
      baseId: 'mekstation',
      baseVersion: 1,
      revision: 2,
      overrides: { rangedPenaltyPerWound: 0 },
    };
    db.prepare(
      "UPDATE campaigns SET payload=json_set(payload,'$.body.houseRules',json(?)) WHERE id=?",
    ).run(JSON.stringify(selection), fixture.entry.campaignId);
    const result = await post(request, fixture.host);
    expect(result.status).toBe(409);
    expect(result.body).toMatchObject({
      code: 'COOP_MISSION_RULES_REVIEW_REQUIRED',
    });
    expect(fixture.census()).toEqual(before);
    expect(getMatchHostRegistry().size()).toBe(0);
  });

  it('refuses hidden information in a campaign without a seed of its own', async () => {
    const before = fixture.census();
    getSQLiteService()
      .getDatabase()
      .prepare(
        "UPDATE campaigns SET payload=json_remove(payload,'$.body.rngSeed') WHERE id=?",
      )
      .run(fixture.entry.campaignId);
    const { config } = fixture.request;
    const response = await post(
      { ...fixture.request, config: { ...config, fogOfWar: true } },
      fixture.host,
    );
    expect(response).toMatchObject({
      status: 409,
      body: { code: 'COOP_MISSION_FOG_WITHOUT_SEED' },
    });
    expect(fixture.census()).toEqual(before);
  });

  it('refuses a solo-bound campaign even after participant review', async () => {
    const db = getSQLiteService().getDatabase();
    db.transaction(() =>
      bindNewSoloOwner(
        db,
        fixture.entry.campaignId,
        'solo-instance',
        'journal',
      ),
    )();
    const before = fixture.census();
    const response = await post(fixture.request, fixture.host);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: 'COOP_MISSION_HOUSE_RULES_UNSUPPORTED',
    });
    expect(fixture.census()).toEqual(before);
    expect(getMatchHostRegistry().size()).toBe(0);
  });

  it('refuses a live selection that diverges from the reviewed settings', async () => {
    const host = fixture.entry.host;
    const real = host.getState;
    jest.spyOn(host, 'getState').mockImplementation(() => ({
      ...real(),
      houseRules: {
        baseId: 'mekstation',
        baseVersion: 1,
        revision: 2,
        overrides: { rangedPenaltyPerWound: 0 },
      },
    }));
    const announcement = jest.spyOn(host, 'announceMissionLaunched');
    const before = fixture.census();
    const response = await post(fixture.request, fixture.host);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: 'COOP_MISSION_RULES_REVIEW_REQUIRED',
    });
    expect(announcement).not.toHaveBeenCalled();
    expect(fixture.census()).toEqual(before);
    expect(getMatchHostRegistry().size()).toBe(0);
  });

  it('refuses guest mission creation and retries before any durable write', async () => {
    const before = fixture.census();
    const record = readCampaign(fixture.entry.campaignId);
    const response = await post(fixture.request, fixture.guest);
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: 'COOP_MISSION_HOST_REQUIRED' });
    expect(fixture.census()).toEqual(before);
    expect(readCampaign(fixture.entry.campaignId)).toEqual(record);
    expect((await post(fixture.request, fixture.host)).status).toBe(201);
    const committed = fixture.census();
    const committedRecord = readCampaign(fixture.entry.campaignId);
    const retry = await post(fixture.request, fixture.guest);
    expect(retry.status).toBe(403);
    expect(fixture.census()).toEqual(committed);
    expect(readCampaign(fixture.entry.campaignId)).toEqual(committedRecord);
  });

  it('refuses a direct mission request when stored repair work blocks a deploying unit', async () => {
    const read = readCampaign(fixture.entry.campaignId);
    assert.equal(read.kind, 'ok');
    if (read.kind !== 'ok') throw new Error('Campaign fixture is unreadable.');
    const record = read.record;
    expect(
      saveCampaign(
        {
          ...record,
          body: {
            ...record.body,
            repairQueue: [
              {
                ticketId: 'blocking-repair',
                unitId: 'unit-host',
                kind: 'armor',
                location: 'CT',
                pointsToRestore: 1,
                expectedHours: 4,
                partsRequired: [],
                source: 'combat',
                matchId: null,
                createdAt: FIXTURE_AT,
                status: 'in-progress',
              },
            ],
          },
        },
        record.version,
      ).kind,
    ).toBe('ok');
    const before = fixture.census();
    const response = await post(fixture.request, fixture.host);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: 'COOP_MISSION_UNIT_NOT_READY',
    });
    expect(fixture.census()).toEqual(before);
    expect(getMatchHostRegistry().size()).toBe(0);
  });

  it('refuses a battle of a contract the company has not reached', async () => {
    const read = readCampaign(fixture.entry.campaignId);
    if (read.kind !== 'ok') throw new Error('Campaign fixture is unreadable.');
    const { record } = read;
    const missionId = 'mission-1';
    const startsIn = (days: number, version: number) => {
      const contract = {
        ...stagedContract(),
        id: missionId,
        systemId: 'Dieron',
        lifecycleRulesVersion: version,
        startDate: addCampaignDays(
          new Date(record.body.currentDate),
          days,
        ).toISOString(),
        endDate: '3999-01-01T00:00:00.000Z',
      };
      getSQLiteService()
        .getDatabase()
        .prepare(
          "UPDATE campaigns SET payload=json_set(payload,'$.body.missions',json(?)) WHERE id=?",
        )
        .run(JSON.stringify([[missionId, contract]]), fixture.entry.campaignId);
    };
    startsIn(1, 3);
    const before = fixture.census();
    expect(await post(fixture.request, fixture.host)).toMatchObject({
      status: 409,
      body: {
        code: 'COOP_MISSION_CONTRACT_NOT_STARTED',
        error: expect.stringContaining('This contract has not started.'),
      },
    });
    expect(fixture.census()).toEqual(before);
    expect(getMatchHostRegistry().size()).toBe(0);

    // One that starts today, and one signed under the older rules.
    for (const [days, version] of [
      [0, 3],
      [1, 2],
    ]) {
      startsIn(days, version);
      const { body } = await post(fixture.request, fixture.host);
      expect(body).not.toMatchObject({
        code: 'COOP_MISSION_CONTRACT_NOT_STARTED',
      });
    }
  });

  it('refuses a tank in toxic air and says why', async () => {
    await fixture.close();
    fixture = await openRouteFixture({
      firstUnitRef: 'vehicles:manticore-heavy-tank',
    });
    const inAir = (air: Parameters<typeof battleConditions>[0]) =>
      post(
        {
          ...fixture.request,
          config: {
            ...fixture.request.config,
            environmentalConditions: battleConditions(air),
          },
        },
        fixture.host,
      );
    const response = await inAir({ taint: 'toxic' });
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: 'COOP_MISSION_UNIT_NOT_READY',
      error: expect.stringMatching(
        /cannot fight in toxic air: it has no environmental sealing\.$/,
      ),
    });
    expect(getMatchHostRegistry().size()).toBe(0);
    expect((await inAir({ atmosphere: 'thin' })).status).toBe(201);
  });

  it('refuses a deploying unit with a broken cockpit and says why', async () => {
    const read = readCampaign(fixture.entry.campaignId);
    assert.equal(read.kind, 'ok');
    if (read.kind !== 'ok') throw new Error('Campaign fixture is unreadable.');
    const record = read.record;
    const state = {
      ...createInitialCombatState({
        unitId: 'unit-host',
        armorPerLocation: { center_torso: 30 },
        structurePerLocation: { center_torso: 20, head: 3 },
      }),
      destroyedComponents: [
        {
          location: 'head',
          slot: 2,
          componentType: 'cockpit',
          name: 'Cockpit',
          destroyedAt: 'match-1',
        },
      ],
    };
    expect(
      saveCampaign(
        {
          ...record,
          body: {
            ...record.body,
            unitCombatStates: {
              ...record.body.unitCombatStates,
              'unit-host': state,
            },
          },
        },
        record.version,
      ).kind,
    ).toBe('ok');
    const response = await post(fixture.request, fixture.host);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: 'COOP_MISSION_UNIT_NOT_READY',
      error: "The cockpit is broken. Repair it before this 'Mech goes out.",
    });
    expect(getMatchHostRegistry().size()).toBe(0);
  });

  it.each([
    'forged',
    'partial',
    'extra',
    'duplicate',
    'reference',
    'pilot',
    'position',
    'owner',
  ] as const)(
    'refuses %s opponent assertions before durable writes',
    async (kind) => {
      // Given
      const opponents = expectedOpponents(
        fixture.entry.campaignId,
        'mission-1',
      ).map(opponentAssertion);
      const first = opponents[0];
      assert.ok(first);
      const assertions =
        kind === 'partial'
          ? [first]
          : kind === 'extra'
            ? [...opponents, { ...first, unitId: 'extra' }]
            : kind === 'duplicate'
              ? [first, first]
              : opponents.map((unit, index) =>
                  index !== 0
                    ? unit
                    : {
                        ...unit,
                        ...(kind === 'forged' ? { unitId: 'forged' } : {}),
                        ...(kind === 'reference'
                          ? {
                              unitRef:
                                'atlas-as7-d' === unit.unitRef
                                  ? 'locust-lct-1v'
                                  : 'atlas-as7-d',
                            }
                          : {}),
                        ...(kind === 'pilot' ? { gunnery: 0 } : {}),
                        ...(kind === 'position'
                          ? { startHex: { q: 0, r: 0 } }
                          : {}),
                        ...(kind === 'owner'
                          ? { ownerPlayerId: fixture.host.playerId }
                          : {}),
                      },
                );
      const before = fixture.census();
      // When
      const response = await post(
        {
          ...fixture.request,
          unitBootstrap: [...fixture.request.unitBootstrap, ...assertions],
        },
        fixture.host,
      );
      // Then
      expect(response.status).toBe(400);
      expect(fixture.census()).toEqual(before);
      expect(getMatchHostRegistry().size()).toBe(0);
    },
  );

  it('refuses a battle with more units than one match holds', async () => {
    jest.spyOn(selector, 'selectBattleOpponents').mockReturnValue(
      Array.from({ length: COOP_MISSION_UNIT_LIMIT }, () => ({
        unitRef: 'atlas-as7-d',
        bv: 1,
      })),
    );
    const before = fixture.census();
    const response = await post(fixture.request, fixture.host);
    expect(response.status).toBe(400);
    expect(JSON.stringify(response.body)).toContain(
      'COOP_MISSION_ROSTER_LIMIT',
    );
    expect(fixture.census()).toEqual(before);
  });

  it('refuses an unresolved server-selected canonical reference before the first match write', async () => {
    // Given: real catalog adaptation, only the policy output is fault-injected.
    jest.spyOn(selector, 'selectBattleOpponents').mockReturnValue([
      { unitRef: 'unknown-canonical-opponent', bv: 1 },
      { unitRef: 'atlas-as7-d', bv: 1 },
    ]);
    const before = fixture.census();
    // When
    const response = await post(fixture.request, fixture.host);
    // Then
    expect(response.status).toBe(400);
    expect(fixture.census()).toEqual(before);
  });

  it.each(['collision', 'unknown-player-ref', '6+6', '8+8'] as const)(
    'uses real accepted claims for the %s roster boundary',
    async (kind) => {
      // Given: both force contributions stay within the schema eight-unit limit.
      const campaignId = `p2b-boundary-${randomUUID()}`;
      const state = await seedCoopCampaign(campaignId, {
        counts: kind === '6+6' ? [6, 6] : kind === '8+8' ? [8, 8] : [1, 1],
        ...(kind === 'collision'
          ? {
              firstUnitId: expectedOpponents(campaignId, 'mission-1')[0]
                ?.unitId,
            }
          : {}),
        ...(kind === 'unknown-player-ref'
          ? { firstUnitRef: 'unknown-canonical-player' }
          : {}),
      });
      const vessel = await post(vesselRequest(state), fixture.host);
      assert.equal(vessel.status, 201, JSON.stringify(vessel.body));
      const sessionId = z
        .object({ matchId: z.string() })
        .parse(vessel.body).matchId;
      const entry = getCampaignHostRegistry().get(sessionId);
      assert.ok(entry);
      await acceptFixtureParticipation(entry, fixture.contributors);
      await reviewFixtureRules(
        entry,
        fixture.contributors.map((c) => c.playerId),
      );
      const request = missionRequest(entry);
      const before = fixture.census();
      // When
      const response = await post(request, fixture.host);
      // Then
      if (kind === '6+6' || kind === '8+8') {
        const sent = kind === '6+6' ? 12 : 16;
        expect(response.status).toBe(201);
        const roster = MissionReplySchema.parse(response.body).meta
          .unitBootstrap;
        expect(roster.filter((unit) => unit.side === 'player')).toHaveLength(
          sent,
        );
        const enemies = roster.length - sent;
        expect(enemies).toBeGreaterThan(12);
        expect(enemies).toBeLessThanOrEqual(sent * 2);
        expect(new Set(roster.map((unit) => unit.unitId)).size).toBe(
          roster.length,
        );
      } else {
        // Only the unknown unit is refused by name, as a design that is gone.
        expect(response.status).toBe(kind === 'unknown-player-ref' ? 409 : 400);
        expect(fixture.census()).toEqual(before);
      }
    },
  );

  it.each(['opponent', 'player-ref', 'config-ref'] as const)(
    'refuses a divergent persisted %s before recovery or launch announcement',
    async (kind) => {
      // Given
      const created = MissionReplySchema.parse(
        (await post(fixture.request, fixture.host)).body,
      );
      const recovery = jest.spyOn(getMatchHostRegistry(), 'getOrCreate');
      const announcement = jest.spyOn(
        fixture.entry.host,
        'announceMissionLaunched',
      );
      const before = fixture.census();
      // When
      const response = await post(
        {
          ...fixture.request,
          ...(kind === 'config-ref'
            ? {
                config: {
                  ...fixture.request.config,
                  encounterId: 'divergent-encounter',
                },
              }
            : {}),
          unitBootstrap:
            kind === 'opponent'
              ? [
                  ...fixture.request.unitBootstrap,
                  ...expectedOpponents(
                    fixture.entry.campaignId,
                    'mission-1',
                  ).map((unit) => ({
                    ...opponentAssertion(unit),
                    unitRef: 'unknown-divergent-reference',
                  })),
                ]
              : fixture.request.unitBootstrap.map((unit) =>
                  kind === 'player-ref'
                    ? { ...unit, unitRef: 'unknown-divergent-player' }
                    : unit,
                ),
        },
        fixture.host,
      );
      // Then
      expect(response.status).toBe(kind === 'opponent' ? 400 : 409);
      expect(recovery).not.toHaveBeenCalled();
      expect(announcement).not.toHaveBeenCalled();
      expect(fixture.census()).toEqual(before);
      expect(
        MissionReplySchema.parse({
          matchId: created.matchId,
          missionMatchId: created.matchId,
          meta: await fixture.store.getMatchMeta(created.matchId),
        }),
      ).toEqual(created);
    },
  );

  it.each([
    ['branchId', 'another-branch'],
    ['revision', 0],
    ['effectiveGeneration', 999],
  ])(
    'refuses a stale %s when the mission has no receipt',
    async (field, value) => {
      // Given
      const before = fixture.census();
      const request = {
        ...fixture.request,
        coopCampaign: {
          ...fixture.request.coopCampaign,
          expectedHead: {
            ...fixture.request.coopCampaign.expectedHead,
            [field]: value,
          },
        },
      };
      // When
      const response = await post(request, fixture.host);
      // Then
      expect(response.status).toBe(409);
      expect(
        z.object({ code: z.string().min(1) }).safeParse(response.body).success,
      ).toBe(true);
      expect(fixture.census()).toEqual(before);
    },
  );

  it('rolls back metadata when an opening-event insert fails', async () => {
    // Given
    const fault = new Database(fixture.matchPath);
    try {
      fault.exec(`CREATE TRIGGER p1a_fail_opening
        BEFORE INSERT ON mp_match_events
        BEGIN SELECT RAISE(ABORT, 'p1a-opening-write-failure'); END`);
      const before = fixture.census();
      // When
      const response = await post(fixture.request, fixture.host);
      // Then
      expect(response.status).toBe(500);
      expect(fixture.census()).toEqual(before);
    } finally {
      fault.close();
    }
  });

  it('recovers an active receipt after its cached host failed to close durably', async () => {
    // Given
    const first = await post(fixture.request, fixture.host);
    expect(first.status).toBe(201);
    const created = MissionReplySchema.parse(first.body);
    const registry = getMatchHostRegistry();
    const closed = registry.get(created.matchId);
    assert.ok(closed);
    const fault = new Database(fixture.matchPath);
    try {
      fault.exec(`CREATE TRIGGER p1a_fail_close
        BEFORE UPDATE OF status ON mp_matches
        WHEN NEW.status = 'completed'
        BEGIN SELECT RAISE(ABORT, 'p1a-close-write-failure'); END`);
      // Native SQLite errors can originate in another Jest realm.
      await expect(closed.closeMatch()).rejects.toMatchObject({
        message: 'p1a-close-write-failure',
        code: 'SQLITE_CONSTRAINT_TRIGGER',
      });
      expect(closed.isClosed()).toBe(true);
      expect((await fixture.store.getMatchMeta(created.matchId)).status).toBe(
        'active',
      );
      fault.exec('DROP TRIGGER p1a_fail_close');
    } finally {
      fault.close();
    }
    const before = fixture.census();
    // When
    const retry = await post(fixture.request, fixture.host);
    // Then
    expect(retry.status).toBe(201);
    expect(MissionReplySchema.parse(retry.body).missionMatchId).toBe(
      created.matchId,
    );
    expect(registry.get(created.matchId)?.isClosed()).toBe(false);
    expect(fixture.census()).toEqual(before);
  });

  it('refuses a divergent retry without closing the successful combat match', async () => {
    // Given
    const first = await post(fixture.request, fixture.host);
    expect(first.status).toBe(201);
    const created = MissionReplySchema.parse(first.body);
    const before = fixture.census();
    const stored = await fixture.store.getMatchMeta(created.matchId);
    // When
    const conflict = await post(
      {
        ...fixture.request,
        config: { ...fixture.request.config, turnLimit: 21 },
      },
      fixture.host,
    );
    // Then
    expect(conflict.status).toBe(409);
    expect(fixture.census()).toEqual(before);
    expect(await fixture.store.getMatchMeta(created.matchId)).toEqual(stored);
    expect(stored.status).toBe('active');
  });

  it('refuses a nonmember even when a matching receipt already exists', async () => {
    // Given
    const first = await post(fixture.request, fixture.host);
    expect(first.status).toBe(201);
    const before = fixture.census();
    const stranger = fixtureIdentity();
    // When
    const response = await post(fixture.request, stranger);
    // Then
    expect(response.status).toBe(403);
    expect(fixture.census()).toEqual(before);
  });

  it('refuses a revoked initiator rather than returning its previous receipt', async () => {
    // Given
    const first = await post(fixture.request, fixture.host);
    expect(first.status).toBe(201);
    revokeCampaignSessionParticipant({
      campaignId: fixture.entry.campaignId,
      sessionId: fixture.entry.matchId,
      participantId: fixture.host.playerId,
      // A removal from before the seat was given would leave it.
      revokedAt: new Date().toISOString(),
    });
    const before = fixture.census();
    // When
    const response = await post(fixture.request, fixture.host);
    // Then
    expect(response.status).toBe(403);
    expect(fixture.census()).toEqual(before);
  });

  it('refuses a new mission while a player has not picked', async () => {
    // Given: only the host has said what they bring.
    await acceptFixtureParticipation(
      fixture.entry,
      fixture.contributors.slice(0, 1),
      'mission-2',
    );
    const request = missionRequest(fixture.entry, 'mission-2');
    const before = fixture.census();
    // When
    const response = await post(request, fixture.host);
    // Then
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: 'COOP_MISSION_PARTICIPATION_REQUIRED',
    });
    expect(fixture.census()).toEqual(before);
  });

  it('refuses a choice inconsistent with the accepted participation', async () => {
    // Given
    const before = fixture.census();
    const request = {
      ...fixture.request,
      coopCampaign: {
        ...fixture.request.coopCampaign,
        contributions: fixture.request.coopCampaign.contributions.map(
          (item) => ({
            ...item,
            choice: 'command-hq',
          }),
        ),
      },
    };
    // When
    const response = await post(request, fixture.host);
    // Then
    expect(response.status).toBe(400);
    expect(fixture.census()).toEqual(before);
  });

  it.each([
    ['foreign ref', { unitRef: 'locust-lct-1v' }],
    ['foreign unit', { unitId: 'not-in-roster' }],
    ['opponent-side teammate', { side: 'opponent' }],
    ['client owner', { ownerPlayerId: 'forged-owner' }],
  ])('refuses %s without creating another match', async (_name, fields) => {
    // Given
    const before = fixture.census();
    const request = {
      ...fixture.request,
      unitBootstrap: fixture.request.unitBootstrap.map((unit) =>
        unit.unitId === 'unit-host' ? { ...unit, ...fields } : unit,
      ),
    };
    // When
    const response = await post(request, fixture.host);
    // Then
    expect(response.status).toBe(400);
    expect(fixture.census()).toEqual(before);
  });

  it('refuses missing contribution choice at the strict request boundary', async () => {
    // Given
    const before = fixture.census();
    const request = {
      ...fixture.request,
      coopCampaign: {
        ...fixture.request.coopCampaign,
        contributions: [{ forceId: 'force-host', unitIds: ['unit-host'] }],
      },
    };
    // When
    const response = await post(request, fixture.host);
    // Then
    expect(response.status).toBe(400);
    expect(fixture.census()).toEqual(before);
  });

  it('refuses duplicate roster rows rather than assigning two runtime units', async () => {
    // Given
    const before = fixture.census();
    const request = {
      ...fixture.request,
      unitBootstrap: [
        ...fixture.request.unitBootstrap,
        fixture.request.unitBootstrap[0],
      ],
    };
    // When
    const response = await post(request, fixture.host);
    // Then
    expect(response.status).toBe(400);
    expect(fixture.census()).toEqual(before);
  });
});
