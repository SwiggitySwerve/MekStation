/** @spec openspec/specs/replay-library/spec.md */
import { GameSide, type IGameCreatedPayload } from '@/types/gameplay';
import {
  DEVELOPMENT_REPLAY_RELEASE,
  REPLAY_FIDELITY_RELEASES,
  assertReplayFidelityRuleRelease,
  isReplayFidelityRuleEnabled,
} from '@/types/gameplay/ReplayFidelityVersion';

import {
  assertBattleOpeningMatches,
  readBattleOpening,
} from '../battleOpening';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
  startGame,
} from '../gameSessionCore';
import { deriveStateAtSequence } from '../gameState';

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

it('pins the two development semantics independently of published reader negotiation', () => {
  const prior = REPLAY_FIDELITY_RELEASES.at(-1)!;
  expect(prior.writer).toBe(2);
  expect(DEVELOPMENT_REPLAY_RELEASE).toEqual({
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
  assertReplayFidelityRuleRelease(prior, DEVELOPMENT_REPLAY_RELEASE);
  for (const rule of Object.values(DEVELOPMENT_REPLAY_RELEASE.rules)) {
    expect(Object.isFrozen(rule)).toBe(true);
    expect(isReplayFidelityRuleEnabled(2, rule)).toBe(false);
    expect(isReplayFidelityRuleEnabled(3, rule)).toBe(true);
  }
});

it('reuses only openings this reader detached and sealed', () => {
  const match = createGameSession({ ...config, houseRules }, [], {
    developmentBattle: true,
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

it('checks identity, ordering and duplicate openings even when the payload is already verified', () => {
  const match = startGame(
    createGameSession({ ...config, houseRules }, [], {
      developmentBattle: true,
    }),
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
  const earlier = createGameSession(config, []).events[0];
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
  const { id, events } = createGameSession({ ...config, houseRules }, [], {
    developmentBattle: true,
  });
  for (const patch of [
    { replayFidelityVersion: 2 },
    { config },
    { replayFidelityVersion: 4 },
  ]) {
    const event = { ...events[0], payload: { ...events[0].payload, ...patch } };
    expect(() =>
      deriveStateAtSequence(id, JSON.parse(JSON.stringify([event])), 0),
    ).toThrow();
  }
});

it('requires an explicit development writer and seals a complete detached opening', () => {
  const supplied = JSON.parse(JSON.stringify(houseRules));
  const match = createGameSession({ ...config, houseRules: supplied }, [], {
    developmentBattle: true,
  });
  supplied.values.rangedPenaltyPerWound = 1;
  expect(match.events[0].payload).toMatchObject({
    replayFidelityVersion: 3,
    config: { ...config, houseRules },
  });
  expect(match.config).toEqual({ ...config, houseRules });
  expect(Object.isFrozen(match.config.houseRules?.values)).toBe(true);
  expect(() => createGameSession({ ...config, houseRules }, [])).toThrow(
    /development/i,
  );
  expect(() =>
    createGameSession(config, [], { developmentBattle: true }),
  ).toThrow(/houseRules/i);
});

it('keeps production at writer 2 even when the caller supplies the development switch', () => {
  const env = jest.replaceProperty(process, 'env', {
    ...process.env,
    NODE_ENV: 'production',
  });
  try {
    expect(createGameSession(config, []).events[0].payload).toMatchObject({
      replayFidelityVersion: 2,
    });
    expect(() =>
      createGameSession({ ...config, houseRules }, [], {
        developmentBattle: true,
      }),
    ).toThrow(/development/i);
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
