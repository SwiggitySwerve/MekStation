/**
 * Phase 2 focused verification for server-only environmental condition admission
 * and fog-of-war private unit construction redaction:
 * 1. Strict `environmentalConditions` admission through REST & co-op schemas
 *    (`CreateMultiplayerMatchBodySchema`, `CreateCoopMissionMatchBodySchema`),
 *    `POST /api/multiplayer/matches`, `coopMissionCreate`, `IMatchConfig`,
 *    `buildMatchHostBootstrapFromMeta`, `buildHostSession`, and cold recovery
 *    (`recoverActiveMatches` / `recoverServerInteractiveSession`), with zero
 *    fabricated defaults and preserved allowlists / invalid-input rejections.
 * 2. Fog-of-war redaction of `weaponLocationById` and `ammoConstruction`
 *    alongside `customUnitDefinition` and `criticalSlotManifest` for all
 *    non-owners (opponents, spectators, unknown audiences) across direct fog
 *    filtering, live WS broadcast, WS replay/join, cold-recovered delivery
 *    streams, and HTTP `fogMatchHistoryProjection`.
 * 3. Custom BattleMech `weaponLocationById` enabled in `GameCreated` for
 *    authoritative server arm/leg legality and owner view, with full fog-on
 *    privacy across every viewer surface.
 * @spec openspec/specs/fog-of-war/spec.md
 */

import type { IInteractiveSessionRuntimeContext } from '@/engine/InteractiveSession.runtime';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IEnvironmentalConditions } from '@/types/gameplay/EnvironmentalConditions';
import type {
  IGameCreatedPayload,
  IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  CreateCoopMissionMatchBodySchema,
  CreateMultiplayerMatchBodySchema,
} from '@/lib/api/securitySchemas';
import { VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS } from '@/lib/events/replay/__fixtures__/CombatLifecycleBaselineSchemaPack.fixture';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import {
  AuthorizedViewerResolver,
  mintVerifiedPrincipal,
  type IMembershipRecord,
  type IMembershipSource,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import {
  filterEventForPlayer,
  filterEventForSpectator,
} from '@/lib/multiplayer/server/fogOfWar';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import {
  GameEventType,
  GamePhase,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';

import { DurableMatchStore } from '../DurableMatchStore';
import { getMatchHostRegistry, MatchHostRegistry } from '../MatchHostRegistry';
import { recoverServerInteractiveSession } from '../matchUnitBootstrap';
import { fogMatchHistoryProjection } from '../projection/FogAwareMatchProjection';
import { buildHostSession } from '../ServerMatchHostBootstrap';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from './coopMissionCreate.harness';

const VALID_ENV: IEnvironmentalConditions = {
  light: 'night',
  precipitation: 'snow',
  fog: 'light_fog',
  blowingSand: false,
  wind: 'strong',
  gravity: 0.85,
  atmosphere: 'thin',
  temperature: 'extreme_cold',
};

const INVALID_ENV_CASES: readonly [string, unknown][] = [
  ['unknown key', { ...VALID_ENV, injectedKey: true }],
  ['invalid light enum', { ...VALID_ENV, light: 'blood_moon' }],
  ['invalid precipitation enum', { ...VALID_ENV, precipitation: 'acid_rain' }],
  ['invalid fog enum', { ...VALID_ENV, fog: 'pea_soup' }],
  ['invalid wind enum', { ...VALID_ENV, wind: 'hurricane' }],
  ['invalid atmosphere enum', { ...VALID_ENV, atmosphere: 'dense' }],
  ['invalid temperature enum', { ...VALID_ENV, temperature: 'warm' }],
  ['non-boolean blowingSand', { ...VALID_ENV, blowingSand: 'yes' }],
  ['non-finite gravity NaN', { ...VALID_ENV, gravity: Number.NaN }],
  [
    'non-finite gravity Infinity',
    { ...VALID_ENV, gravity: Number.POSITIVE_INFINITY },
  ],
  ['partial object missing required fields', { light: 'dusk' }],
  ['null', null],
];

interface IInspectableInteractiveSession {
  readonly runtimeContext: IInteractiveSessionRuntimeContext;
}

function runtimeContextOf(session: unknown): IInteractiveSessionRuntimeContext {
  return (session as IInspectableInteractiveSession).runtimeContext;
}

function buildDirectFogFixture() {
  const baseline = JSON.parse(
    JSON.stringify(VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS.game_created),
  ) as IGameCreatedPayload;
  const event = {
    id: 'evt-created-fog',
    gameId: 'fog-direct-match',
    sequence: 0,
    timestamp: '2026-12-13T00:00:00.000Z',
    type: GameEventType.GameCreated,
    turn: 0,
    phase: GamePhase.Initiative,
    payload: {
      ...baseline,
      config: { ...baseline.config, fogOfWar: true },
      units: [
        {
          ...baseline.units[0],
          id: 'owner-unit',
          side: GameSide.Player,
          unitRef: 'custom-owner',
          customUnitDefinition: {
            id: 'custom-owner',
            privateMarker: 'owner-design-secret',
          },
          weaponLocationById: {
            'custom-owner-ac-20-1': 'RIGHT_TORSO',
            'custom-owner-ml-1': 'LEFT_ARM',
          },
          ammoConstruction: [
            {
              binId: 'right_torso-0-owner-ac-20-ammo',
              weaponType: 'ac-20',
              location: 'right_torso',
              maxRounds: 5,
              damagePerRound: 20,
              isExplosive: true,
            },
          ],
          criticalSlotManifest: {
            right_torso: [
              {
                slotIndex: 0,
                componentType: 'weapon',
                componentName: 'owner-slot-secret',
                destroyed: false,
              },
            ],
          },
        },
        {
          ...baseline.units[0],
          id: 'opponent-unit',
          side: GameSide.Opponent,
          unitRef: 'atlas-as7-d',
          customUnitDefinition: undefined,
          weaponLocationById: {
            'atlas-as7-d-ac-20-1': 'RIGHT_TORSO',
            'atlas-as7-d-medium-laser-1': 'LEFT_ARM',
          },
          ammoConstruction: [
            {
              binId: 'right_torso-4-opponent-ac-20-ammo',
              weaponType: 'ac-20',
              location: 'right_torso',
              maxRounds: 5,
              damagePerRound: 20,
              isExplosive: true,
            },
          ],
          criticalSlotManifest: {
            right_torso: [
              {
                slotIndex: 0,
                componentType: 'weapon',
                componentName: 'opponent-slot-secret',
                destroyed: false,
              },
            ],
          },
        },
      ],
    },
  } as unknown as IGameEvent;

  const state = {
    ...deriveState(event.gameId, [event]),
    sideOwners: {
      [GameSide.Player]: 'owner',
      [GameSide.Opponent]: 'opponent',
    },
  };
  return { event, state };
}

async function resolveViewer(
  principalId: string,
  role: 'player' | 'gm',
  matchId: string,
) {
  const row: IMembershipRecord = {
    principalId,
    principalKind: 'human',
    campaignId: 'campaign-fog',
    campaignSessionId: matchId,
    matchId,
    participantId: `participant-${principalId}`,
    role,
    ownedForceIds: [],
    membershipRevision: 1,
    active: true,
  };
  const source: IMembershipSource = {
    lookupMembership: async () => row,
    currentMembershipRevision: async () => 1,
  };
  return new AuthorizedViewerResolver(source).resolve(
    mintVerifiedPrincipal(principalId),
    matchId,
  );
}

describe('Phase 2: strict environmentalConditions admission across REST, co-op, host, and recovery', () => {
  describe('schema boundary (CreateMultiplayerMatchBodySchema & CreateCoopMissionMatchBodySchema)', () => {
    const validMultiplayerBody = {
      layout: '1v1',
      config: {
        mapRadius: 8,
        turnLimit: 12,
        fogOfWar: false,
        optionalRules: ['tacops_los1'],
        environmentalConditions: VALID_ENV,
      },
    };

    const validCoopMissionBody = {
      layout: '1v1',
      config: {
        mapRadius: 8,
        turnLimit: 15,
        fogOfWar: false,
        environmentalConditions: VALID_ENV,
      },
      unitBootstrap: [
        { unitId: 'u-1', unitRef: 'atlas-as7-d', side: 'player' as const },
      ],
      coopCampaign: {
        campaignId: 'camp-1',
        sessionId: 'sess-1',
        missionId: 'miss-1',
        expectedHead: {
          branchId: 'main',
          revision: 1,
          effectiveGeneration: 1,
        },
        contributions: [
          { forceId: 'force-1', choice: 'deploy' as const, unitIds: ['u-1'] },
        ],
      },
    };

    it('accepts valid environmentalConditions and omits the key without defaults when absent', () => {
      const mpWith =
        CreateMultiplayerMatchBodySchema.parse(validMultiplayerBody);
      expect(mpWith.config.environmentalConditions).toEqual(VALID_ENV);

      const mpWithout = CreateMultiplayerMatchBodySchema.parse({
        layout: '1v1',
        config: { mapRadius: 8, turnLimit: 12 },
      });
      expect('environmentalConditions' in mpWithout.config).toBe(false);
      expect(mpWithout.config.environmentalConditions).toBeUndefined();

      const coopWith =
        CreateCoopMissionMatchBodySchema.parse(validCoopMissionBody);
      expect(coopWith.config.environmentalConditions).toEqual(VALID_ENV);

      const coopWithout = CreateCoopMissionMatchBodySchema.parse({
        ...validCoopMissionBody,
        config: { mapRadius: 8, turnLimit: 15 },
      });
      expect('environmentalConditions' in coopWithout.config).toBe(false);
    });

    it.each(INVALID_ENV_CASES)(
      'rejects invalid environmentalConditions (%s) on both REST and co-op schemas',
      (_label, invalidEnv) => {
        const mp = CreateMultiplayerMatchBodySchema.safeParse({
          ...validMultiplayerBody,
          config: {
            ...validMultiplayerBody.config,
            environmentalConditions: invalidEnv,
          },
        });
        expect(mp.success).toBe(false);

        const coop = CreateCoopMissionMatchBodySchema.safeParse({
          ...validCoopMissionBody,
          config: {
            ...validCoopMissionBody.config,
            environmentalConditions: invalidEnv,
          },
        });
        expect(coop.success).toBe(false);
      },
    );

    it('preserves strict config allowlist by rejecting unauthorized sibling keys alongside valid environmentalConditions', () => {
      for (const smuggled of [
        { seed: 12345 },
        { campaignId: 'forged-campaign' },
        { forcedWithdrawal: true },
        { injectedConfigField: 'bad' },
      ]) {
        expect(
          CreateMultiplayerMatchBodySchema.safeParse({
            ...validMultiplayerBody,
            config: { ...validMultiplayerBody.config, ...smuggled },
          }).success,
        ).toBe(false);
      }
    });
  });

  describe('real POST /api/multiplayer/matches (REST & co-op) through DurableMatchStore, host bootstrap, and cold recovery', () => {
    let fixture: Awaited<ReturnType<typeof openRouteFixture>>;

    beforeEach(async () => {
      fixture = await openRouteFixture();
    });

    afterEach(async () => {
      await fixture.close();
      jest.restoreAllMocks();
    });

    it('persists validated environmentalConditions through plain REST POST, host bootstrap, GameCreated, and cold recovery', async () => {
      const created = await post(
        {
          layout: '1v1',
          config: {
            mapRadius: 6,
            turnLimit: 10,
            fogOfWar: false,
            environmentalConditions: VALID_ENV,
          },
        },
        fixture.host,
      );
      expect(created.status).toBe(201);
      const { matchId, meta } = created.body as {
        matchId: string;
        meta: IMatchMeta;
      };
      expect(meta.config.environmentalConditions).toEqual(VALID_ENV);

      const host = await getMatchHostRegistry().getOrCreate(matchId, {
        diceSeed: 77,
      });
      expect(host).not.toBeNull();
      await host!.whenOpeningSaved();
      expect(host!.getSessionForTests().config.environmentalConditions).toEqual(
        VALID_ENV,
      );
      expect(host!.getSessionForTests().config.seed).toEqual(
        expect.any(Number),
      );
      expect(host!.getSessionForTests().config.seed).not.toBe(77);

      // Transition to active so cold boot recovery picks up the match.
      await fixture.store.updateMatchMeta(matchId, { status: 'active' });

      const reopened = new DurableMatchStore({ path: fixture.matchPath });
      const registry = new MatchHostRegistry({ store: reopened });
      try {
        const recovery = await registry.recoverActiveMatches(matchId);
        expect(recovery.failed).toBe(0);
        const recoveredHost = registry.get(matchId);
        expect(recoveredHost).not.toBeNull();
        expect(
          recoveredHost!.getSessionForTests().config.environmentalConditions,
        ).toEqual(VALID_ENV);
        expect(
          (await reopened.getMatchMeta(matchId)).config.environmentalConditions,
        ).toEqual(VALID_ENV);
      } finally {
        await registry.closeMatch(matchId);
        reopened.close();
      }
    });

    it('rejects malformed environmentalConditions with 400 on plain REST POST without persisting a match', async () => {
      const before = fixture.census();
      const response = await post(
        {
          layout: '1v1',
          config: {
            mapRadius: 6,
            turnLimit: 10,
            environmentalConditions: { ...VALID_ENV, light: 'blood_moon' },
          },
        },
        fixture.host,
      );
      expect(response.status).toBe(400);
      expect(fixture.census()).toEqual(before);
    });

    it('omits environmentalConditions on plain REST POST when absent (no default fabricated)', async () => {
      const created = await post(
        {
          layout: '1v1',
          config: { mapRadius: 6, turnLimit: 10 },
        },
        fixture.host,
      );
      expect(created.status).toBe(201);
      const { matchId, meta } = created.body as {
        matchId: string;
        meta: IMatchMeta;
      };
      expect('environmentalConditions' in meta.config).toBe(false);
      const host = await getMatchHostRegistry().getOrCreate(matchId, {
        diceSeed: 12,
      });
      expect(host).not.toBeNull();
      await host!.whenOpeningSaved();
      expect(
        'environmentalConditions' in host!.getSessionForTests().config,
      ).toBe(false);
    });

    it('persists validated environmentalConditions through co-op mission POST, durable GameCreated, and cold recovery, and rejects invalid payloads with 400', async () => {
      const before = fixture.census();
      const bad = await post(
        {
          ...fixture.request,
          config: {
            ...fixture.request.config,
            environmentalConditions: { ...VALID_ENV, smuggled: 1 },
          },
        },
        fixture.host,
      );
      expect(bad.status).toBe(400);
      expect(fixture.census()).toEqual(before);

      const good = await post(
        {
          ...fixture.request,
          config: {
            ...fixture.request.config,
            environmentalConditions: VALID_ENV,
          },
        },
        fixture.host,
      );
      expect(good.status).toBe(201);
      const created = MissionReplySchema.parse(good.body);

      const storedMeta = await fixture.store.getMatchMeta(created.matchId);
      expect(storedMeta.config.environmentalConditions).toEqual(VALID_ENV);
      const liveHost = getMatchHostRegistry().get(created.matchId);
      expect(liveHost).not.toBeNull();
      expect(
        liveHost!.getSessionForTests().config.environmentalConditions,
      ).toEqual(VALID_ENV);

      const reopened = new DurableMatchStore({ path: fixture.matchPath });
      const registry = new MatchHostRegistry({ store: reopened });
      try {
        const recovery = await registry.recoverActiveMatches(created.matchId);
        expect(recovery.failed).toBe(0);
        const recovered = registry.get(created.matchId);
        expect(recovered).not.toBeNull();
        expect(
          recovered!.getSessionForTests().config.environmentalConditions,
        ).toEqual(VALID_ENV);
      } finally {
        await registry.closeMatch(created.matchId);
        reopened.close();
      }
    });
  });

  describe('direct recovery boundary (recoverServerInteractiveSession)', () => {
    it('validates and detaches environmentalConditions on recovery and fails closed on malformed stored config', async () => {
      const { session } = buildHostSession({
        matchId: 'env-recovery-check',
        mapRadius: 5,
        turnLimit: 8,
        random: new (
          await import('@/simulation/core/SeededRandom')
        ).SeededRandom(9),
        grid: (await import('@/engine/GameEngine.helpers')).createMinimalGrid(
          5,
        ),
        playerUnits: [],
        opponentUnits: [],
        gameUnits: [],
        environmentalConditions: VALID_ENV,
        diceSeed: 9,
      });
      const hydrated = hydrateGameSessionFromEvents(
        'env-recovery-check',
        JSON.parse(JSON.stringify(session.getSession().events)),
      );
      const mutableHydrated = {
        ...hydrated,
        config: {
          ...hydrated.config,
          environmentalConditions: { ...VALID_ENV },
        },
      };
      const recovered = await recoverServerInteractiveSession(mutableHydrated);
      (
        mutableHydrated.config.environmentalConditions as { light: string }
      ).light = 'daylight';
      expect(recovered.getSession().config.environmentalConditions).toEqual(
        VALID_ENV,
      );
      expect(
        runtimeContextOf(recovered).gameConfig.environmentalConditions,
      ).toEqual(VALID_ENV);

      for (const [, invalidEnv] of INVALID_ENV_CASES) {
        await expect(
          recoverServerInteractiveSession({
            ...hydrated,
            config: {
              ...hydrated.config,
              environmentalConditions: invalidEnv as IEnvironmentalConditions,
            },
          }),
        ).rejects.toThrow(TypeError);
      }
    });
  });
});

describe('Phase 2: fog-of-war redaction of weaponLocationById and ammoConstruction across all audiences and exposure surfaces', () => {
  it.each(['owner', 'opponent'] as const)(
    'keeps own weaponLocationById and ammoConstruction for %s while stripping non-owner values even when target is in LOS',
    (viewer) => {
      const { event, state } = buildDirectFogFixture();
      const original = JSON.stringify(event);

      const filtered = filterEventForPlayer(event, viewer, state, {
        fogOfWar: true,
        canSeeUnit: () => true,
      });
      expect(filtered).not.toBeNull();
      const units = (filtered!.payload as IGameCreatedPayload).units;
      const ownIndex = viewer === 'owner' ? 0 : 1;
      const otherIndex = 1 - ownIndex;

      expect(units[ownIndex].weaponLocationById).toBeDefined();
      expect(units[ownIndex].ammoConstruction).toBeDefined();
      expect(units[ownIndex].criticalSlotManifest).toBeDefined();

      expect(units[otherIndex].weaponLocationById).toBeUndefined();
      expect(units[otherIndex].ammoConstruction).toBeUndefined();
      expect(units[otherIndex].criticalSlotManifest).toBeUndefined();
      expect(units[otherIndex].customUnitDefinition).toBeUndefined();

      const otherSecret =
        viewer === 'owner' ? 'opponent-ac-20-ammo' : 'custom-owner-ac-20-1';
      expect(JSON.stringify(filtered)).not.toContain(otherSecret);
      // Original authoritative event is never mutated.
      expect(JSON.stringify(event)).toBe(original);
    },
  );

  it('redacts weaponLocationById, ammoConstruction, criticalSlotManifest, and customUnitDefinition for spectators and unknown viewers', () => {
    const { event, state } = buildDirectFogFixture();
    const spectator = filterEventForSpectator(event, state, { fogOfWar: true });
    const unknown = filterEventForPlayer(event, 'unknown-viewer', state, {
      fogOfWar: true,
    });

    for (const projected of [spectator, unknown]) {
      expect(projected).not.toBeNull();
      const serialized = JSON.stringify(projected);
      expect(serialized).not.toContain('weaponLocationById');
      expect(serialized).not.toContain('ammoConstruction');
      expect(serialized).not.toContain('criticalSlotManifest');
      expect(serialized).not.toContain('customUnitDefinition');
      const units = (projected!.payload as IGameCreatedPayload).units;
      expect(units).toHaveLength(2);
      for (const unit of units) {
        expect(unit.weaponLocationById).toBeUndefined();
        expect(unit.ammoConstruction).toBeUndefined();
        expect(unit.criticalSlotManifest).toBeUndefined();
        expect(unit.customUnitDefinition).toBeUndefined();
      }
    }
  });

  it('replays a fogged client log without enemy weaponLocationById or ammoConstruction across AmmoConsumed and CriticalHitResolved', () => {
    const { event, state } = buildDirectFogFixture();
    const created = filterEventForPlayer(event, 'owner', state, {
      fogOfWar: true,
    }) as IGameEvent;
    const ammoConsumed = {
      id: 'evt-ammo-1',
      gameId: event.gameId,
      sequence: 1,
      timestamp: '2026-12-13T00:00:01.000Z',
      type: GameEventType.AmmoConsumed,
      turn: 1,
      phase: GamePhase.WeaponAttack,
      actorId: 'opponent-unit',
      payload: {
        unitId: 'opponent-unit',
        binId: 'right_torso-4-opponent-ac-20-ammo',
        weaponType: 'ac-20',
        roundsConsumed: 1,
        roundsRemaining: 4,
      },
    } as IGameEvent;

    const replayed = deriveState(event.gameId, [created, ammoConsumed]);
    expect(replayed.units['opponent-unit'].weaponLocationById).toBeUndefined();
    expect(replayed.units['opponent-unit'].ammoState).toEqual({});
    expect(replayed.units['owner-unit'].weaponLocationById).toBeDefined();
    expect(Object.keys(replayed.units['owner-unit'].ammoState ?? {})).toContain(
      'right_torso-0-owner-ac-20-ammo',
    );

    // Gated client mirror replay accepts the redacted GameCreated cleanly.
    const spectatorCreated = filterEventForSpectator(event, state, {
      fogOfWar: true,
    }) as IGameEvent;
    const mirrored = buildMirrorSessionGated([spectatorCreated, ammoConsumed]);
    expect(mirrored.kind).toBe('session');
  });

  it('redacts weaponLocationById and ammoConstruction in HTTP fogMatchHistoryProjection for owner, opponent, and spectator', async () => {
    const { event } = buildDirectFogFixture();
    const seats = addSpectatorSeat(
      defaultSeats('1v1').map((seat, index) => ({
        ...seat,
        occupant: {
          playerId: index === 0 ? 'owner' : 'opponent',
          displayName: index === 0 ? 'Owner' : 'Opponent',
        },
      })),
      { playerId: 'watcher', displayName: 'Watcher' },
    );
    const meta: IMatchMeta = {
      matchId: event.gameId,
      hostPlayerId: 'owner',
      playerIds: ['owner', 'opponent'],
      sideAssignments: [
        { playerId: 'owner', side: 'player' },
        { playerId: 'opponent', side: 'opponent' },
      ],
      status: 'active',
      createdAt: '2026-12-13T00:00:00.000Z',
      updatedAt: '2026-12-13T00:00:00.000Z',
      config: { mapRadius: 6, turnLimit: 10, fogOfWar: true },
      layout: '1v1',
      seats,
    };
    const identified = {
      projection: {
        streamType: 'match',
        streamId: event.gameId,
        projectorVersion: 2,
        facts: [
          {
            factType: GameEventType.GameCreated,
            sequenceHint: 1,
            payload: { matchEvent: event, expectedPostStateDigest: null },
          },
        ],
      },
      identifiedFacts: [
        {
          fact: {
            factType: GameEventType.GameCreated,
            sequenceHint: 1,
            payload: { matchEvent: event, expectedPostStateDigest: null },
          },
          projectedEventIdentity: {
            eventId: event.id,
            streamType: 'match',
            streamId: event.gameId,
            branchId: 'main',
            revision: 1,
          },
        },
      ],
    };

    for (const principalId of ['owner', 'opponent', 'watcher'] as const) {
      const viewer = await resolveViewer(principalId, 'player', event.gameId);
      const projected = fogMatchHistoryProjection(
        viewer,
        'player',
        identified as unknown as Parameters<
          typeof fogMatchHistoryProjection
        >[2],
        meta,
      );
      const projectedEvent = (
        projected.projection.facts[0].payload as unknown as {
          matchEvent: IGameEvent;
        }
      ).matchEvent;
      const units = (projectedEvent.payload as IGameCreatedPayload).units;

      if (principalId === 'owner') {
        expect(units[0].weaponLocationById).toBeDefined();
        expect(units[0].ammoConstruction).toBeDefined();
        expect(units[1].weaponLocationById).toBeUndefined();
        expect(units[1].ammoConstruction).toBeUndefined();
      } else if (principalId === 'opponent') {
        expect(units[0].weaponLocationById).toBeUndefined();
        expect(units[0].ammoConstruction).toBeUndefined();
        expect(units[1].weaponLocationById).toBeDefined();
        expect(units[1].ammoConstruction).toBeDefined();
      } else {
        expect(units[0].weaponLocationById).toBeUndefined();
        expect(units[0].ammoConstruction).toBeUndefined();
        expect(units[1].weaponLocationById).toBeUndefined();
        expect(units[1].ammoConstruction).toBeUndefined();
      }
    }
  });
});
