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
import { hasFieldWorks } from '@/types/gameplay/TerrainTypeDefinitions';
import { TerrainType, type IHexTerrain } from '@/types/gameplay/TerrainTypes';

import { trenchFits } from '../fieldWorks';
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

const session = (sequencedTurns: boolean, hexTerrain?: IHexTerrain[]) =>
  createGameSession(sequencedConfig(5), [turnUnit('p1'), turnUnit('o1')], {
    id: 'works',
    sequencedTurns,
    hexTerrain,
  });
const openingOf = (battle: ReturnType<typeof session>) =>
  battle.events[0] as IGameEvent & { payload: IGameCreatedPayload };
const restamped = (payload: IGameCreatedPayload, version: 2 | 3 | 4 | 5) => ({
  ...payload,
  replayFidelityVersion: version,
});

it.each([
  ['alternating', true, 4],
  ['six-phase', false, 3],
] as const)(
  'records 5 for a trench in an %s battle and the usual version without one',
  (_label, sequencedTurns, usual) => {
    const version = (hexTerrain?: IHexTerrain[]) =>
      openingOf(session(sequencedTurns, hexTerrain)).payload
        .replayFidelityVersion;
    expect(version(TRENCH)).toBe(5);
    expect(version(SAND)).toBe(usual);
    expect(version()).toBe(usual);
  },
);

it.each([true, false])(
  'changes only the version and the ground of the opening (alternating %s)',
  (sequencedTurns) => {
    const text = (hexTerrain: IHexTerrain[]) =>
      JSON.stringify(openingOf(session(sequencedTurns, hexTerrain)).payload);
    const usual = sequencedTurns ? 4 : 3;
    expect(
      text(TRENCH)
        .replace(
          '"replayFidelityVersion":5',
          `"replayFidelityVersion":${usual}`,
        )
        .replace(',{"type":"trench","level":1}', ''),
    ).toBe(text(SAND));
  },
);

it.each([true, false])(
  'rebuilds the same battle from its record (alternating %s)',
  (sequencedTurns) => {
    const restored = cold(session(sequencedTurns, TRENCH));
    expect(restored.currentState.sequencedTurns ?? false).toBe(sequencedTurns);
    expect(openingOf(restored).payload.hexTerrain).toEqual(TRENCH);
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
    }).opening.replayFidelityVersion;
  expect(opening(TRENCH)).toBe(5);
  expect(opening(SAND)).toBe(3);
});

it('asks a version 4 reader to reload, and leaves it every other battle', () => {
  const reader = LIVE_TURN_RELEASE.writer;
  const trench = session(true, TRENCH);
  expect(isReplayLogAboveReaderMax(trench.events, reader)).toBe(true);
  expect(() =>
    readReplayFidelityVersion(openingOf(trench).payload, reader),
  ).toThrow('reload-required: Reload this tab to open this match.');
  expect(isReplayLogAboveReaderMax(session(true, SAND).events, reader)).toBe(
    false,
  );
});

it.each([2, 3, 4] as const)('refuses a trench stamped %i', (version) => {
  const { payload } = openingOf(session(version === 4, TRENCH));
  expect(() => readBattleOpening(restamped(payload, version))).toThrow();
  const { payload: sand } = openingOf(session(version !== 3, SAND));
  if (version > 2)
    expect(readBattleOpening(restamped(sand, version))).toBeDefined();
});

it('still requires the alternating order in version 4', () => {
  const { turnSequence: _order, ...payload } = openingOf(
    session(true, SAND),
  ).payload;
  expect(() => readBattleOpening(payload)).toThrow();
});

it('introduces exactly one rule', () => {
  expect(
    Object.keys(BATTLEFIELD_RELEASE.rules).filter(
      (name) => !Object.hasOwn(LIVE_TURN_RELEASE.rules, name),
    ),
  ).toEqual(['infantryTrenches']);
});

it.each([
  TerrainType.Water,
  TerrainType.Road,
  TerrainType.Pavement,
  TerrainType.Bridge,
  TerrainType.Building,
])('has no trench in %s', (type) => {
  expect(trenchFits([{ type }])).toBe(false);
  expect(trenchFits([{ type: TerrainType.Sand }])).toBe(true);
  expect(hasFieldWorks(ground(type))).toBe(false);
});
