import { GameSide, type IGameCreatedPayload } from '@/types/gameplay';
import {
  RECORDED_BATTLE_RELEASE,
  REPLAY_FIDELITY_RELEASES,
  assertReplayFidelityRuleRelease,
  isReplayFidelityRuleEnabled,
} from '@/types/gameplay/ReplayFidelityVersion';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';

import {
  assertBattleOpeningMatches,
  isPublishedBattleHistory,
  readBattleOpening,
  prepareUnlinkedBattle,
} from '../battleOpening';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
  startGame,
} from '../gameSessionCore';
import { deriveState } from '../gameState';

const config = {
  mapRadius: 6,
  turnLimit: 30,
  victoryConditions: ['destruction'],
  optionalRules: ['tacops_los1', 'terrain:forest'],
  seed: 91,
};
const houseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 13,
  values: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
} as const;

it('appends the two recorded battle rules without changing the original releases', () => {
  const prior = REPLAY_FIDELITY_RELEASES[1];
  expect(REPLAY_FIDELITY_RELEASES[2]).toBe(RECORDED_BATTLE_RELEASE);
  expect(prior.writer).toBe(2);
  expect(RECORDED_BATTLE_RELEASE).toEqual({
    writer: 3,
    rules: {
      recordedHouseRules: {
        introducedIn: 3,
        definition:
          'Require a complete, pinned houseRules block and seed in GameCreated. Resolve using the recorded values.',
      },
      campaignDeployment: {
        introducedIn: 3,
        definition:
          'Use recorded campaign condition and place off-board starting units on the nearest free hex in their deployment half.',
      },
    },
  });
  assertReplayFidelityRuleRelease(prior, RECORDED_BATTLE_RELEASE);
  for (const rule of Object.values(RECORDED_BATTLE_RELEASE.rules)) {
    expect(Object.isFrozen(rule)).toBe(true);
    expect(isReplayFidelityRuleEnabled(2, rule)).toBe(false);
    expect(isReplayFidelityRuleEnabled(3, rule)).toBe(true);
  }
});

it('reuses only openings this reader detached and sealed', () => {
  const match = createGameSession({ ...config, houseRules }, [], {
    quickMeta: { bvTotal: 7 },
  });
  const opening = match.events[0].payload as IGameCreatedPayload;
  expect(readBattleOpening(opening)).toBe(opening);
  expect(Object.isFrozen(opening.quickMeta)).toBe(true);
  const external = Object.freeze(JSON.parse(JSON.stringify(opening)));
  const sealed = readBattleOpening(external);
  expect(sealed).not.toBe(external);
  external.config.houseRules.values.rangedPenaltyPerWound = 9;
  expect(() => readBattleOpening(external)).toThrow();
  expect(readBattleOpening(sealed)).toBe(sealed);
  expect(sealed.config.houseRules).toEqual(houseRules);
  const alteredStorage = Object.create({
    toJSON: () => ({ ...opening, config }),
  });
  Object.assign(alteredStorage, opening);
  expect(() => readBattleOpening(alteredStorage)).toThrow();
  expect(() =>
    assertBattleOpeningMatches({
      ...match,
      config: { ...config, houseRules, seed: 12 },
    }),
  ).toThrow(/settings/);
  expect(() =>
    assertBattleOpeningMatches({
      ...match,
      currentState: { ...match.currentState, rangedRules: undefined },
    }),
  ).toThrow(/settings/);
});

it.each([true, false])(
  'refuses a runtime whose turn rules disagree with its live flag (%s)',
  (sequencedTurns) => {
    const match = createGameSession(config, [], { sequencedTurns });
    expect(assertBattleOpeningMatches(match)).toBe(match.events[0].payload);
    expect(() =>
      assertBattleOpeningMatches({
        ...match,
        currentState: {
          ...match.currentState,
          sequencedTurns: sequencedTurns ? undefined : true,
        },
      }),
    ).toThrow(/settings/);
  },
);

it('checks identity, ordering and duplicate openings even when the payload is already verified', () => {
  const match = startGame(
    createGameSession({ ...config, houseRules }, []),
    GameSide.Player,
  );
  const [first, second] = match.events;
  for (const bad of [
    [{ ...first, gameId: 'different' }, second],
    [second, first],
    [first, { ...second, sequence: 2 }],
    [first, { ...first, sequence: 1 }],
  ])
    expect(() => hydrateGameSessionFromEvents(match.id, bad)).toThrow();
  const earlier = historicalBattleOpening(match.id, config);
  expect(() =>
    hydrateGameSessionFromEvents(match.id, [
      { ...earlier, gameId: match.id },
      { ...first, sequence: 1 },
    ]),
  ).toThrow();
  const legacy = { ...earlier, gameId: match.id };
  expect(() =>
    hydrateGameSessionFromEvents(
      match.id,
      [legacy, { ...legacy, sequence: 1 }],
      {
        continuation: true,
        verifiedSource: 'd5b4184e848829c6f087996691178522d7d90f72',
      },
    ),
  ).toThrow(/duplicate/i);
  expect(
    hydrateGameSessionFromEvents(match.id, match.events).events[0].payload,
  ).toBe(first.payload);
});

it('guards direct event review as well as hydration against a forged producer or stripped choices', () => {
  const { id, events } = createGameSession({ ...config, houseRules }, []);
  for (const patch of [
    { replayFidelityVersion: 2 },
    { config },
    { replayFidelityVersion: 4 },
  ]) {
    const event = { ...events[0], payload: { ...events[0].payload, ...patch } };
    expect(() =>
      deriveState(id, JSON.parse(JSON.stringify([event]))),
    ).toThrow();
  }
});

it('seals a complete detached opening', () => {
  const supplied = JSON.parse(JSON.stringify(houseRules));
  const match = createGameSession({ ...config, houseRules: supplied }, []);
  supplied.values.rangedPenaltyPerWound = 1;
  expect(match.events[0].payload).toMatchObject({
    replayFidelityVersion: 3,
    config: { ...config, houseRules },
  });
  expect(match.config).toEqual({ ...config, houseRules });
  expect(Object.isFrozen(match.config.houseRules?.values)).toBe(true);
  const { seed: _missing, ...withoutSeed } = config;
  expect(() => createGameSession({ ...withoutSeed, houseRules }, [])).toThrow(
    /seed/,
  );
  expect(createGameSession(config, []).config.houseRules?.sourceRevision).toBe(
    0,
  );
});

it('uses the current producer in production for defaults and resolved choices', () => {
  const env = jest.replaceProperty(process, 'env', {
    ...process.env,
    NODE_ENV: 'production',
  });
  try {
    expect(createGameSession(config, []).events[0].payload).toMatchObject({
      replayFidelityVersion: 3,
      config: { seed: config.seed, houseRules: { sourceRevision: 0 } },
    });
    expect(
      createGameSession({ ...config, houseRules }, []).events[0].payload,
    ).toMatchObject({
      replayFidelityVersion: 3,
      config: { ...config, houseRules },
    });
  } finally {
    env.restore();
  }
});

it('refuses an incomplete, unversioned or duplicated battle rule at hydration', () => {
  const event = createGameSession(config, []).events[0];
  for (const [replayFidelityVersion, patch] of [
    [3, {}],
    [3, { houseRules, mapRadius: 51 }],
    [3, { houseRules, turnLimit: -1 }],
    [3, { houseRules, seed: 4294967296 }],
    [2, { houseRules }],
    [3, { houseRules: { ...houseRules, baseVersion: 2 } }],
    [
      3,
      { houseRules: { ...houseRules, values: { hullDownCover: 'replace' } } },
    ],
    [
      3,
      {
        houseRules: {
          ...houseRules,
          values: { ...houseRules.values, flag: true },
        },
      },
    ],
    [3, { houseRules, optionalRules: ['hull_down_cover=stack'] }],
  ] as const) {
    const changed = {
      ...event,
      payload: {
        ...event.payload,
        replayFidelityVersion,
        config: { ...config, ...patch },
      },
    };
    expect(() =>
      hydrateGameSessionFromEvents(
        event.gameId,
        JSON.parse(JSON.stringify([changed])),
      ),
    ).toThrow();
  }
});

describe('unlinked battle recording', () => {
  it('always records pinned defaults with the real seed and flags', () => {
    expect(prepareUnlinkedBattle(config, 91)).toMatchObject({
      ...config,
      houseRules: { sourceRevision: 0 },
    });
    const unlinked = {
      ...config,
      optionalRules: [...config.optionalRules],
      seed: null,
    };
    const staged = prepareUnlinkedBattle(unlinked, 0);
    const expected = {
      ...config,
      seed: 0,
      houseRules: {
        baseId: 'mekstation',
        baseVersion: 1,
        sourceRevision: 0,
        values: { rangedPenaltyPerWound: 1, hullDownCover: 'replace' },
      },
    };
    unlinked.optionalRules.push('changed-after-launch');
    expect(staged).toEqual(expected);
    expect(Object.isFrozen(staged.houseRules?.values)).toBe(true);
    const opened = createGameSession(staged, []);
    expect(opened.config).toEqual(expected);
    expect(opened.currentState.rangedRules).toEqual(expected.houseRules.values);
  });

  it.each([
    { campaignId: 'campaign' },
    { houseRules },
    { seed: 90 },
    { optionalRules: ['hull_down_cover=stack'] },
  ])('refuses ambiguous or campaign-controlled inputs %j', (patch) => {
    expect(() => prepareUnlinkedBattle({ ...config, ...patch }, 91)).toThrow();
  });
  it.each([-1, 2 ** 32, 0.125, Infinity, NaN])(
    'refuses an invalid actual seed %s',
    (seed) => {
      expect(() =>
        prepareUnlinkedBattle({ ...config, seed: null }, seed),
      ).toThrow();
    },
  );
});

it('never publishes the sandbox battle, by match id or by event', () => {
  const match = startGame(
    createGameSession(prepareUnlinkedBattle(config, config.seed), []),
    GameSide.Player,
  );
  const sandbox = match.events.map((event) => ({
    ...event,
    gameId: 'sandbox',
  }));
  expect(isPublishedBattleHistory(match.id, match.events)).toBe(true);
  expect(isPublishedBattleHistory('sandbox', sandbox)).toBe(false);
  // The match id alone is enough, whatever its events are called.
  expect(isPublishedBattleHistory('sandbox', [match.events[1]])).toBe(false);
  expect(isPublishedBattleHistory(match.id, [match.events[1]])).toBe(true);
  expect(isPublishedBattleHistory(match.id, [sandbox[1]])).toBe(false);
});

it('publishes no battle on a long map, whatever its id', () => {
  const battle = (size: { mapRadius: number; mapHalfWidth?: number }) =>
    createGameSession(
      prepareUnlinkedBattle({ ...config, ...size }, config.seed),
      [],
    );
  const hexagon = battle({ mapRadius: 17 });
  const long = battle({ mapRadius: 19, mapHalfWidth: 11 });
  expect(isPublishedBattleHistory(hexagon.id, hexagon.events)).toBe(true);
  expect(isPublishedBattleHistory(long.id, long.events)).toBe(false);
});
