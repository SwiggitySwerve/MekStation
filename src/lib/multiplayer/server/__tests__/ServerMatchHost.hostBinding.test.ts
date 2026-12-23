/**
 * Phase 5 host binding: `ServerMatchHost.create(matchId, …)` is the trusted
 * source of the opening's match id, and a recovered recorded session never
 * rolls private dice from the public `config.seed`.
 * @spec docs/CAMPAIGN-HOUSE-RULES.md
 * @spec openspec/specs/game-session-management/spec.md
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IInteractiveSessionRuntimeContext } from '@/engine/InteractiveSession.runtime';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import { SeededD6Roller } from '@/simulation/core';
import {
  readLogReplayFidelityVersion,
  LIVE_TURN_RELEASE,
  RECORDED_BATTLE_RELEASE,
} from '@/types/gameplay/ReplayFidelityVersion';

import type { IMatchHostBootstrap } from '../ServerMatchHostBootstrap';

import { CryptoDiceRoller } from '../CryptoDiceRoller';
import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { rebuildSessionFromEvents } from '../MatchRecovery';
import { buildMatchHostBootstrapFromMeta } from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';

const MATCH_ID = 'phase5-host-binding';
const AT = '2026-12-14T00:00:00.000Z';
const RECORDED: RecordedHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 4,
  values: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
};
/** Server dice chosen independently of any seed. */
const SCRIPT = [6, 1, 5, 2, 4, 3, 6, 6, 1, 1];

function hostedMeta(config: Partial<IMatchMeta['config']> = {}): IMatchMeta {
  return {
    matchId: MATCH_ID,
    hostPlayerId: 'host',
    playerIds: ['host'],
    sideAssignments: [{ playerId: 'host', side: 'player' }],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 8, fogOfWar: false, ...config },
    unitBootstrap: [],
  };
}

async function boundBootstrap(): Promise<IMatchHostBootstrap> {
  return buildMatchHostBootstrapFromMeta(
    hostedMeta({ houseRules: RECORDED, optionalRules: ['terrain:clear'] }),
  );
}

function withoutMatchId(bootstrap: IMatchHostBootstrap): IMatchHostBootstrap {
  const { matchId: _matchId, ...rest } = bootstrap;
  return rest;
}

function runtimeOf(
  session: InteractiveSession,
): IInteractiveSessionRuntimeContext {
  return (
    session as unknown as {
      readonly runtimeContext: IInteractiveSessionRuntimeContext;
    }
  ).runtimeContext;
}

/** Every store method, so a refusal can prove it wrote nothing at all. */
function spyOnStore(store: IMatchStore): jest.SpyInstance[] {
  const methods = new Set<string>();
  for (
    let proto: object | null = store;
    proto !== null && proto !== Object.prototype;
    proto = Object.getPrototypeOf(proto) as object | null
  ) {
    for (const key of Object.getOwnPropertyNames(proto)) {
      if (
        key !== 'constructor' &&
        typeof Reflect.get(store, key) === 'function'
      )
        methods.add(key);
    }
  }
  return Array.from(methods).map((key) =>
    jest.spyOn(store as unknown as Record<string, () => unknown>, key),
  );
}

describe.each(['memory', 'durable'])(
  'ServerMatchHost.create binds the trusted match id (%s store)',
  (kind) => {
    let store: InMemoryMatchStore | DurableMatchStore;
    const hosts: ServerMatchHost[] = [];

    beforeEach(() => {
      store =
        kind === 'memory'
          ? new InMemoryMatchStore()
          : new DurableMatchStore({ path: ':memory:' });
    });

    afterEach(async () => {
      for (const host of hosts.splice(0)) await host.closeMatch();
      jest.restoreAllMocks();
      if (store instanceof DurableMatchStore) store.close();
    });

    it('supplies the host match id to a bound opening that omits it', async () => {
      await store.createMatch(
        hostedMeta({ houseRules: RECORDED, optionalRules: ['terrain:clear'] }),
      );
      const host = ServerMatchHost.create(
        MATCH_ID,
        store,
        withoutMatchId(await boundBootstrap()),
      );
      hosts.push(host);
      await host.whenOpeningSaved();

      const live = host.getSessionForTests();
      expect(live.id).toBe(MATCH_ID);
      expect(live.config.houseRules).toEqual(RECORDED);
      const stored = await store.getEvents(MATCH_ID, 0);
      expect(stored.length).toBeGreaterThan(0);
      expect(stored.every((event) => event.gameId === MATCH_ID)).toBe(true);
    });

    it('supplies the host match id to an unbound opening that omits it', async () => {
      await store.createMatch(hostedMeta());
      const bootstrap = await buildMatchHostBootstrapFromMeta(hostedMeta());
      const host = ServerMatchHost.create(
        MATCH_ID,
        store,
        withoutMatchId(bootstrap),
      );
      hosts.push(host);
      await host.whenOpeningSaved();

      expect(host.getSessionForTests().id).toBe(MATCH_ID);
      const stored = await store.getEvents(MATCH_ID, 0);
      expect(stored.every((event) => event.gameId === MATCH_ID)).toBe(true);
    });

    it.each([
      ['another match', 'phase5-other-match'],
      ['an empty id', ''],
    ])(
      'refuses a bootstrap naming %s before building a session or writing',
      async (_label, conflicting) => {
        await store.createMatch(
          hostedMeta({
            houseRules: RECORDED,
            optionalRules: ['terrain:clear'],
          }),
        );
        const before = await store.getMatchMeta(MATCH_ID);
        const bootstrap = await boundBootstrap();
        // buildHostSession reads gameUnits first; a refusal must come sooner.
        let sessionInputsRead = 0;
        const conflicted = Object.defineProperty(
          { ...bootstrap, matchId: conflicting },
          'gameUnits',
          {
            enumerable: true,
            get: () => {
              sessionInputsRead += 1;
              return bootstrap.gameUnits;
            },
          },
        ) as IMatchHostBootstrap;
        const spies = spyOnStore(store);

        expect(() =>
          ServerMatchHost.create(MATCH_ID, store, conflicted),
        ).toThrow(/conflicts with host match/);

        expect(sessionInputsRead).toBe(0);
        for (const spy of spies) expect(spy).not.toHaveBeenCalled();
        jest.restoreAllMocks();
        expect(await store.getEvents(MATCH_ID, 0)).toEqual([]);
        expect(await store.getMatchMeta(MATCH_ID)).toEqual(before);
      },
    );
  },
);

describe('recovery folds never roll from the public seed', () => {
  let store: InMemoryMatchStore;

  beforeEach(() => {
    store = new InMemoryMatchStore();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function hostedLog(): Promise<{
    readonly seed: number;
    readonly events: Awaited<ReturnType<IMatchStore['getEvents']>>;
  }> {
    const meta = hostedMeta({
      houseRules: RECORDED,
      optionalRules: ['terrain:clear'],
    });
    await store.createMatch(meta);
    const host = ServerMatchHost.create(
      MATCH_ID,
      store,
      await boundBootstrap(),
    );
    await host.whenOpeningSaved();
    const seed = host.getSessionForTests().config.seed;
    if (typeof seed !== 'number') throw new Error('hosted opening has no seed');
    return { seed, events: await store.getEvents(MATCH_ID, 0) };
  }

  it('a rebuilt hosted session refuses to roll instead of using config.seed', async () => {
    const { seed, events } = await hostedLog();
    const rebuilt = await rebuildSessionFromEvents(MATCH_ID, events);

    // Recorded settings survive the fold.
    expect(rebuilt.getSession().config.houseRules).toEqual(RECORDED);
    expect(rebuilt.getSession().config.optionalRules).toEqual([
      'terrain:clear',
    ]);
    expect(rebuilt.getSession().config.seed).toBe(seed);

    const roller = runtimeOf(rebuilt).d6Roller;
    expect(roller).toBeDefined();
    expect(() => roller!()).toThrow(/trusted host dice/);
  });

  it.each([
    [RECORDED_BATTLE_RELEASE.writer, false],
    [LIVE_TURN_RELEASE.writer, true],
  ] as const)(
    'a producer-%i hosted session without bound meta rules refuses as well',
    async (writer, sequencedTurns) => {
      await store.createMatch(hostedMeta());
      const host = ServerMatchHost.create(MATCH_ID, store, {
        ...(await buildMatchHostBootstrapFromMeta(hostedMeta())),
        sequencedTurns,
      });
      await host.whenOpeningSaved();
      const events = await store.getEvents(MATCH_ID, 0);
      expect(readLogReplayFidelityVersion(events)).toBe(writer);
      const rebuilt = await rebuildSessionFromEvents(MATCH_ID, events);

      // Both releases record the writer's defaults when no overrides are bound.
      expect(rebuilt.getSession().config.houseRules).toBeDefined();
      expect(rebuilt.getSession().config.houseRules).not.toEqual(RECORDED);
      expect(typeof rebuilt.getSession().config.seed).toBe('number');
      expect(() => runtimeOf(rebuilt).d6Roller!()).toThrow(/trusted host dice/);
      await host.closeMatch();
    },
  );

  it('the recovered host continues on its trusted roller with the recorded settings', async () => {
    const { seed, events } = await hostedLog();
    let draw = 0;
    jest
      .spyOn(CryptoDiceRoller.prototype, 'd6')
      .mockImplementation(() => SCRIPT[draw++ % SCRIPT.length]);
    const rebuilt = await rebuildSessionFromEvents(MATCH_ID, events);
    const host = await ServerMatchHost.recover(MATCH_ID, store, rebuilt);

    expect(host.getSessionForTests().config.houseRules).toEqual(RECORDED);
    const roller = runtimeOf(
      (host as unknown as { readonly session: InteractiveSession }).session,
    ).d6Roller!;
    const rolled = Array.from({ length: SCRIPT.length }, () => roller());
    expect(rolled).toEqual(SCRIPT);
    const publicStream = new SeededD6Roller(seed);
    expect(rolled).not.toEqual(
      Array.from({ length: SCRIPT.length }, () => publicStream.rollD6()),
    );
    await host.closeMatch();
  });
});
