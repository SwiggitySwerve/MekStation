/** Which battles record producer 5, and who may read them. */
import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { readBattleOpening } from '@/lib/events/replay/RecordedBattleOpening';
import { acceptReplayStoredImage } from '@/lib/events/replay/ReplayEventAcceptance';
import { createRunnerOpening } from '@/simulation/runner/SimulationRunnerOpening';
import {
  BATTLEFIELD_RELEASE,
  LIVE_TURN_RELEASE,
  isReplayLogAboveReaderMax,
  readReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';
import { TerrainType, type IHexTerrain } from '@/types/gameplay/TerrainTypes';

import { createGameSession } from '../gameSession';
import { cold } from './sequenced.test-helpers';
import { sequencedConfig, turnUnit } from './sequencedRoster';

const ground = (...types: TerrainType[]): IHexTerrain[] => [
  {
    coordinate: { q: 1, r: 0 },
    elevation: 0,
    features: types.map((type) => ({ type, level: 1 })),
  },
];
const TRENCH = ground(TerrainType.Sand, TerrainType.Trench);
const SAND = ground(TerrainType.Sand);
const RAMPART = ground(TerrainType.Rampart);
const CLEAR: IHexTerrain[] = [
  { ...RAMPART[0]!, features: [{ type: TerrainType.Clear, level: 0 }] },
];

const session = (sequencedTurns: boolean, hexTerrain?: IHexTerrain[]) =>
  createGameSession(sequencedConfig(5), [turnUnit('p1'), turnUnit('o1')], {
    id: 'works',
    sequencedTurns,
    hexTerrain,
  });
const openingOf = (battle: ReturnType<typeof session>) =>
  battle.events[0] as IGameEvent & { payload: IGameCreatedPayload };

it.each([
  ['alternating', true, 4],
  ['six-phase', false, 3],
] as const)(
  'records 5 for a trench or rampart in an %s battle and the usual version without one',
  (_label, sequencedTurns, usual) => {
    const version = (hexTerrain?: IHexTerrain[]) =>
      openingOf(session(sequencedTurns, hexTerrain)).payload
        .replayFidelityVersion;
    expect(version(TRENCH)).toBe(5);
    expect(version(RAMPART)).toBe(5);
    expect(version(SAND)).toBe(usual);
    expect(version(CLEAR)).toBe(usual);
    expect(version()).toBe(usual);
  },
);

// The start of an opening, in the order its keys are written.
it.each([
  [
    true,
    '{"replayFidelityVersion":4,"turnSequence":"alternating","config":{',
    '{"replayFidelityVersion":5,"turnSequence":"alternating","config":{',
  ],
  [
    false,
    '{"replayFidelityVersion":3,"meleeDamageOnce":true,"config":{',
    '{"replayFidelityVersion":5,"turnSequence":"six-phase","meleeDamageOnce":true,"config":{',
  ],
])(
  'changes only the stamp and the ground of the opening (alternating %s)',
  (sequencedTurns, usual, battlefield) => {
    const text = (hexTerrain: IHexTerrain[]) =>
      JSON.stringify(openingOf(session(sequencedTurns, hexTerrain)).payload);
    expect(text(SAND).slice(0, usual.length)).toBe(usual);
    expect(
      text(TRENCH)
        .replace(battlefield, usual)
        .replace(',{"type":"trench","level":1}', ''),
    ).toBe(text(SAND));
    // What `builtRamparts` says is stored: level 1, and no other terrain.
    expect(
      text(RAMPART)
        .replace(battlefield, usual)
        .replace('{"type":"rampart","level":1}', '{"type":"clear","level":0}'),
    ).toBe(text(CLEAR));
  },
);

it.each([
  [true, TRENCH],
  [false, TRENCH],
  [true, RAMPART],
  [false, RAMPART],
])(
  'rebuilds the same battle from its record (alternating %s, %j)',
  (sequencedTurns, works) => {
    const restored = cold(session(sequencedTurns, works));
    expect(restored.currentState.sequencedTurns ?? false).toBe(sequencedTurns);
    expect(openingOf(restored).payload.hexTerrain).toEqual(works);
    acceptReplayStoredImage(restored.events[0]!, 'simulation-report-jsonl');
  },
);

it('records 5 for a trench in a simulated battle too', () => {
  const played = session(false);
  const opening = (seededHexTerrain: IHexTerrain[]) =>
    createRunnerOpening({
      config: {
        seed: 1,
        turnLimit: 5,
        unitCount: { player: 1, opponent: 1 },
        mapRadius: 5,
      },
      units: played.units,
      initialState: played.currentState,
      seededHexTerrain,
      producerSeed: 1,
    }).opening;
  expect(opening(TRENCH)).toMatchObject({
    replayFidelityVersion: 5,
    turnSequence: 'six-phase',
  });
  expect(JSON.stringify(opening(SAND))).toContain(
    '"minesMetOnTheWay":true,"replayFidelityVersion":3,"directResolution":true,',
  );
});

it('asks a version 4 reader to reload, and leaves it every other battle', () => {
  const reader = LIVE_TURN_RELEASE.writer;
  for (const works of [TRENCH, RAMPART]) {
    const battle = session(true, works);
    expect(isReplayLogAboveReaderMax(battle.events, reader)).toBe(true);
    expect(() =>
      readReplayFidelityVersion(openingOf(battle).payload, reader),
    ).toThrow('reload-required: Reload this tab to open this match.');
  }
  expect(isReplayLogAboveReaderMax(session(true, SAND).events, reader)).toBe(
    false,
  );
});

it.each([3, 4] as const)('refuses field works stamped %i', (version) => {
  const { payload } = openingOf(session(version === 4, SAND));
  expect(payload.replayFidelityVersion).toBe(version);
  expect(readBattleOpening(payload)).toBe(payload);
  for (const hexTerrain of [TRENCH, RAMPART])
    expect(() => readBattleOpening({ ...payload, hexTerrain })).toThrow(
      'field works require producer 5',
    );
});

// Versions 1 and 2 recorded neither house rules nor an order of play.
it.each([undefined, 1, 2] as const)(
  'refuses field works in an old opening stamped %s, and reads sand there',
  (replayFidelityVersion) => {
    const old = (hexTerrain: IHexTerrain[]): IGameCreatedPayload => ({
      ...(replayFidelityVersion && { replayFidelityVersion }),
      config: sequencedConfig(5),
      units: [turnUnit('p1'), turnUnit('o1')],
      hexTerrain,
    });
    const sand = old(SAND);
    expect(readBattleOpening(sand)).toBe(sand);
    for (const works of [TRENCH, RAMPART])
      expect(() => readBattleOpening(old(works))).toThrow(
        'Field works require replay producer 5.',
      );
  },
);

it.each([
  ['version 4', true, SAND],
  ['version 5, alternating', true, TRENCH],
  ['version 5, six phases', false, TRENCH],
] as const)(
  'refuses an opening of %s that does not name its order of play',
  (_label, sequencedTurns, hexTerrain) => {
    const { payload } = openingOf(session(sequencedTurns, [...hexTerrain]));
    const { turnSequence: _order, ...nameless } = payload;
    expect(readBattleOpening(payload)).toBeDefined();
    expect(() => readBattleOpening(nameless)).toThrow('turnSequence');
  },
);

it('keeps the name of six phases out of versions 3 and 4', () => {
  for (const sequencedTurns of [true, false]) {
    const { payload } = openingOf(session(sequencedTurns, SAND));
    expect(() =>
      readBattleOpening({ ...payload, turnSequence: 'six-phase' }),
    ).toThrow('turnSequence');
  }
});

it('introduces exactly the rules of a battlefield', () => {
  expect(
    Object.keys(BATTLEFIELD_RELEASE.rules).filter(
      (name) => !Object.hasOwn(LIVE_TURN_RELEASE.rules, name),
    ),
  ).toEqual([
    'infantryTrenches',
    'rectangularBoards',
    'infantryTunnels',
    'builtRamparts',
  ]);
});
