/**
 * Server-only environmental conditions: the request schemas and the match
 * route admit them strictly and never fill in a default, and a recovered
 * battle keeps them or refuses a malformed stored value.
 */

import type { IInteractiveSessionRuntimeContext } from '@/engine/InteractiveSession.runtime';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IEnvironmentalConditions } from '@/types/gameplay/EnvironmentalConditions';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  CreateCoopMissionMatchBodySchema,
  CreateMultiplayerMatchBodySchema,
} from '@/lib/api/securitySchemas';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import { DurableMatchStore } from '../DurableMatchStore';
import { getMatchHostRegistry, MatchHostRegistry } from '../MatchHostRegistry';
import { recoverServerInteractiveSession } from '../matchUnitBootstrap';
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

    /** A cold boot recovers the match with the stored and played conditions. */
    async function expectRecoveredConditions(matchId: string): Promise<void> {
      const reopened = new DurableMatchStore({ path: fixture.matchPath });
      const registry = new MatchHostRegistry({ store: reopened });
      try {
        const recovery = await registry.recoverActiveMatches(matchId);
        expect(recovery.failed).toBe(0);
        const recovered = registry.get(matchId);
        expect(recovered).not.toBeNull();
        expect(
          recovered!.getSessionForTests().config.environmentalConditions,
        ).toEqual(VALID_ENV);
        expect(
          (await reopened.getMatchMeta(matchId)).config.environmentalConditions,
        ).toEqual(VALID_ENV);
      } finally {
        await registry.closeMatch(matchId);
        reopened.close();
      }
    }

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

      await expectRecoveredConditions(matchId);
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

      await expectRecoveredConditions(created.matchId);
    });
  });

  describe('direct recovery boundary (recoverServerInteractiveSession)', () => {
    it('validates and detaches environmentalConditions on recovery and fails closed on malformed stored config', async () => {
      const { session } = buildHostSession({
        matchId: 'env-recovery-check',
        mapRadius: 5,
        turnLimit: 8,
        random: new SeededRandom(9),
        grid: createMinimalGrid(5),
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
