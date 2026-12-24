import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
/**
 * Phase 5.1 hosted sessions: scenario flags and server-resolved house rules
 * from stored match metadata to the host bootstrap and the actual opening.
 * @see docs/CAMPAIGN-HOUSE-RULES.md
 */
import type {
  IGameCreatedPayload,
  IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import {
  CreateCoopMissionMatchBodySchema,
  CreateMultiplayerMatchBodySchema,
} from '@/lib/api/securitySchemas';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';
import { CURRENT_REPLAY_FIDELITY_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import { readBattleOpening } from '@/utils/gameplay/battleOpening';

import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { buildMatchHostBootstrapFromMeta } from '../matchUnitBootstrap';
import { buildHostSession } from '../ServerMatchHostBootstrap';

const RECORDED: RecordedHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 4,
  values: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
};

/** The stored shape the co-op create path writes: `{ ...body.config, fogOfWar }`. */
function createdMeta(config: Partial<IMatchMeta['config']> = {}): IMatchMeta {
  const now = '2026-12-14T00:00:00.000Z';
  return {
    matchId: 'coop-phase5-host-open',
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host'],
    sideAssignments: [{ playerId: 'pid_host', side: 'player' }],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: {
      mapRadius: 6,
      turnLimit: 12,
      fogOfWar: false,
      contractId: 'contract-5',
      scenarioId: 'scenario-5',
      encounterId: 'encounter-5',
      ...config,
    },
    unitBootstrap: [],
    coopMission: {
      campaignId: 'campaign-5',
      sessionId: 'session-5',
      missionId: 'mission-5',
      acceptedHead: { branchId: 'main', revision: 2, effectiveGeneration: 1 },
      requestFingerprint: 'fp-5',
    },
  };
}

function openingOf(events: readonly IGameEvent[]): IGameCreatedPayload {
  const created = events.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  if (!created) throw new Error('no GameCreated');
  return created.payload as IGameCreatedPayload;
}

describe('hosted opening: scenario flags', () => {
  it('carries nonempty terrain and scenario flags from created meta to GameCreated', async () => {
    const flags = ['terrain:clear', 'forest_fire'];
    const meta = createdMeta({ optionalRules: flags, houseRules: RECORDED });

    const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
      diceSeed: 77,
    });
    flags.push('mutated-after-bootstrap');
    const { session } = buildHostSession(bootstrap);
    const live = session.getSession();
    const opening = openingOf(live.events);

    expect(bootstrap.optionalRules).toEqual(['terrain:clear', 'forest_fire']);
    expect(opening.config.optionalRules).toEqual([
      'terrain:clear',
      'forest_fire',
    ]);
    expect(live.config.optionalRules).toEqual(opening.config.optionalRules);
    expect(opening.replayFidelityVersion).toBe(CURRENT_REPLAY_FIDELITY_VERSION);
    expect(opening.config.houseRules).toEqual(RECORDED);
    expect(opening.config.seed).toBe(bootstrap.random.snapshot() >>> 0);
    expect(live.id).toBe(meta.matchId);
    expect(opening.config.campaignId).toBe('campaign-5');
    expect(opening.config.encounterId).toBe('encounter-5');
  });

  it('keeps reserved-looking flags on retained logs and refuses a new unbound linked launch', async () => {
    const flags = ['hull_down_cover=stack'];
    const historical = historicalBattleOpening('old-coop', {
      mapRadius: 6,
      turnLimit: 12,
      victoryConditions: [],
      optionalRules: flags,
      campaignId: 'campaign-5',
    });
    expect(
      readBattleOpening(historical.payload as IGameCreatedPayload).config
        .optionalRules,
    ).toEqual(flags);
    const bootstrap = await buildMatchHostBootstrapFromMeta(
      createdMeta({ optionalRules: flags }),
    );
    expect(() => buildHostSession(bootstrap)).toThrow(
      /authorized campaign rules|battle choice/,
    );
  });
});

describe('hosted opening: server-resolved house rules', () => {
  it('omits the binding entirely for metadata without house rules', async () => {
    const bootstrap = await buildMatchHostBootstrapFromMeta(createdMeta());

    expect(Object.hasOwn(bootstrap, 'houseRules')).toBe(false);
  });

  it('binds a detached, frozen copy of valid recorded rules', async () => {
    const values: Record<string, unknown> = { ...RECORDED.values };
    const source = { ...RECORDED, values } as RecordedHouseRules;
    const bootstrap = await buildMatchHostBootstrapFromMeta(
      createdMeta({ houseRules: source }),
    );
    values.hullDownCover = 'replace';

    expect(bootstrap.houseRules).toEqual(RECORDED);
    expect(bootstrap.houseRules).not.toBe(source);
    expect(Object.isFrozen(bootstrap.houseRules)).toBe(true);
    expect(Object.isFrozen(bootstrap.houseRules?.values)).toBe(true);
  });

  it.each([
    ['missing values', { ...RECORDED, values: undefined }],
    ['partial values', { ...RECORDED, values: { rangedPenaltyPerWound: 0 } }],
    ['extra key', { ...RECORDED, revision: 4 }],
    [
      'extra value',
      { ...RECORDED, values: { ...RECORDED.values, smuggled: 1 } },
    ],
    ['unknown base', { ...RECORDED, baseVersion: 2 }],
    ['negative revision', { ...RECORDED, sourceRevision: -1 }],
    [
      'unselectable value',
      { ...RECORDED, values: { ...RECORDED.values, rangedPenaltyPerWound: 2 } },
    ],
    [
      'historical calculation',
      {
        ...RECORDED,
        values: { rangedPenaltyPerWound: 1, hullDownCover: 'legacy-open' },
      },
    ],
    ['draft shape', { baseId: 'mekstation', baseVersion: 1, overrides: {} }],
    ['null', null],
  ])('refuses forged %s before any unit is adapted', async (_name, forged) => {
    const meta = createdMeta({
      houseRules: forged as unknown as RecordedHouseRules,
    });
    const withUnknownUnit: IMatchMeta = {
      ...meta,
      unitBootstrap: [
        { unitId: 'u1', unitRef: 'no-such-unit-ref', side: 'player' },
      ],
    };

    await expect(
      buildMatchHostBootstrapFromMeta(withUnknownUnit),
    ).rejects.toThrow(/houseRules/);
  });

  it('refuses a flag that would shadow a typed choice once rules are bound', async () => {
    await expect(
      buildMatchHostBootstrapFromMeta(
        createdMeta({
          houseRules: RECORDED,
          optionalRules: ['terrain:clear', 'hull_down_cover=stack'],
        }),
      ),
    ).rejects.toThrow(/battle choice/);
  });

  it('writes the real match id and public simulation seed without leaking the private dice seed', async () => {
    const bootstrap = await buildMatchHostBootstrapFromMeta(
      createdMeta({ houseRules: RECORDED, optionalRules: ['terrain:clear'] }),
    );

    const { session } = buildHostSession({ ...bootstrap, diceSeed: 70023 });
    const live = session.getSession();
    const opening = openingOf(live.events);
    expect(live.id).toBe(createdMeta().matchId);
    expect(live.events.every((e) => e.gameId === live.id)).toBe(true);
    expect(opening.replayFidelityVersion).toBe(CURRENT_REPLAY_FIDELITY_VERSION);
    expect(opening.turnSequence).toBe('alternating');
    expect(opening.config).toMatchObject({
      houseRules: RECORDED,
      optionalRules: ['terrain:clear'],
      seed: bootstrap.random.snapshot() >>> 0,
    });
    expect(JSON.stringify(live.events)).not.toContain('70023');
    expect(live.currentState.rangedRules).toEqual(RECORDED.values);
    expect(live.config).toEqual(opening.config);
    expect(Object.isFrozen(live.config.houseRules?.values)).toBe(true);
  });

  it('keeps the wire admission strict: clients cannot send house rules', () => {
    const parsed = CreateCoopMissionMatchBodySchema.safeParse({
      config: { mapRadius: 6, turnLimit: 12, houseRules: RECORDED },
      layout: '1v1',
      unitBootstrap: [],
      coopCampaign: {
        campaignId: 'campaign-5',
        sessionId: 'session-5',
        missionId: 'mission-5',
        expectedHead: {
          branchId: 'main',
          revision: 2,
          effectiveGeneration: 1,
        },
        contributions: [],
      },
    });

    expect(parsed.success).toBe(false);
    expect(
      parsed.error?.issues.some(
        (issue) =>
          issue.code === 'unrecognized_keys' &&
          issue.keys.includes('houseRules'),
      ),
    ).toBe(true);
  });
});

describe.each(['memory', 'durable'])(
  'immutable hosted settings in %s storage',
  (kind) => {
    const create = () =>
      kind === 'memory'
        ? new InMemoryMatchStore()
        : new DurableMatchStore({ path: ':memory:' });
    let store: ReturnType<typeof create>;
    beforeEach(() => {
      store = create();
    });
    afterEach(() => {
      if (store instanceof DurableMatchStore) store.close();
    });

    it('refuses changing or dropping a saved choice or its launch facts with either metadata writer', async () => {
      const meta = createdMeta({
        houseRules: RECORDED,
        optionalRules: ['terrain:clear'],
      });
      const { matchId, config } = meta;
      await store.createMatch(meta);
      const original = await store.getMatchMeta(matchId);
      for (const patch of [
        {
          config: { ...config, houseRules: { ...RECORDED, sourceRevision: 5 } },
        },
        { config: createdMeta().config },
        { config: { ...config, optionalRules: [] } },
        { config: undefined },
        {
          unitBootstrap: [
            { unitId: 'another', side: 'player' as const, unitRef: 'new' },
          ],
        },
        {
          status: meta.status,
          coopMission: { ...meta.coopMission, requestFingerprint: 'replaced' },
        },
      ]) {
        await expect(store.updateMatchMeta(matchId, patch)).rejects.toThrow(
          /immutable/,
        );
        await expect(
          store.updateMatchMetaIf(matchId, { expectedRevision: 0 }, patch),
        ).rejects.toThrow(/immutable/);
        expect(await store.getMatchMeta(matchId)).toEqual(original);
      }
      await store.updateMatchMeta(matchId, {
        config: JSON.parse(JSON.stringify(config)),
        hostPlayerId: 'next-host',
      });
      expect(await store.getMatchMeta(matchId)).toMatchObject({
        hostPlayerId: 'next-host',
        config,
        revision: 1,
      });
    });

    it('cannot attach recorded rules retrospectively', async () => {
      const meta = createdMeta();
      await store.createMatch(meta);
      await expect(
        store.updateMatchMeta(meta.matchId, {
          config: { ...meta.config, houseRules: RECORDED },
        }),
      ).rejects.toThrow(/immutable/);
      expect(
        (await store.getMatchMeta(meta.matchId)).config,
      ).not.toHaveProperty('houseRules');
    });

    it('detaches the accepted configuration from input and outward aliases', async () => {
      const flags = ['terrain:clear'];
      const values = { ...RECORDED.values };
      const meta = createdMeta({
        houseRules: { ...RECORDED, values },
        optionalRules: flags,
      });
      await store.createMatch(meta);
      values.hullDownCover = 'replace';
      flags.push('changed');
      const received = await store.getMatchMeta(meta.matchId);
      expect(received.config.houseRules).toEqual(RECORDED);
      expect(received.config.optionalRules).toEqual(['terrain:clear']);
      Reflect.set(
        received.config.houseRules!.values,
        'hullDownCover',
        'replace',
      );
      Reflect.set(received, 'config', createdMeta().config);
      await store.updateMatchMeta(meta.matchId, { hostPlayerId: 'new-host' });
      expect(
        (await store.getMatchMeta(meta.matchId)).config.houseRules,
      ).toEqual(RECORDED);
    });
  },
);

describe('hosted opening: minefields', () => {
  const FEW = { count: 8, density: 10 };
  const open = async (meta: IMatchMeta, diceSeed?: number) =>
    buildHostSession(
      await buildMatchHostBootstrapFromMeta(meta, { diceSeed }),
    ).session.getSession();

  it('lays the configured fields on the server, into state and opening', async () => {
    const meta = createdMeta({ minefields: FEW, houseRules: RECORDED });
    const live = await open(meta, 77);
    const fields = live.currentState.minefields ?? {};

    expect(Object.keys(fields)).toHaveLength(8);
    expect(openingOf(live.events).minefields).toEqual(fields);
    expect((await open(meta, 77)).currentState.minefields).toEqual(fields);
  });

  it('does not place them by the public simulation seed', async () => {
    const meta = createdMeta({ minefields: FEW, houseRules: RECORDED });
    const laid = [];
    for (let match = 0; match < 3; match++)
      laid.push(JSON.stringify((await open(meta)).currentState.minefields));
    expect(new Set(laid).size).toBeGreaterThan(1);
  });

  it('opens a match without the setting with no fields', async () => {
    const live = await open(createdMeta({ houseRules: RECORDED }), 77);
    expect(live.currentState.minefields).toBeUndefined();
    expect(openingOf(live.events)).not.toHaveProperty('minefields');
  });

  it('refuses a count the choices do not have, at the wire and at the host', async () => {
    const body = (minefields?: unknown) => ({
      layout: '1v1',
      config: {
        mapRadius: 8,
        turnLimit: 8,
        ...(minefields ? { minefields } : {}),
      },
    });
    const parse = (minefields?: unknown) =>
      CreateMultiplayerMatchBodySchema.safeParse(body(minefields));
    expect(parse(FEW)).toMatchObject({
      success: true,
      data: { config: { minefields: FEW } },
    });
    expect(parse().success).toBe(true);
    expect(parse({ count: 5000, density: 10 }).success).toBe(false);
    await expect(
      buildMatchHostBootstrapFromMeta(
        createdMeta({ minefields: { count: 5000, density: 10 } }),
      ),
    ).rejects.toThrow(/Unsupported minefield setting/);
  });
});
