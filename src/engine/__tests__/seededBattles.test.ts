/**
 * The same seed must give the same battle. Every battle here is played twice
 * between catalog units, the second time with `Math.random` returning other
 * numbers, so one roll outside the seed shows up as a counted draw and, when it
 * matters, as a different log.
 */
import type { IAdaptedUnit } from '@/engine/types';

import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';
import { SKIRMISH_UNIT_FAMILIES } from '@/types/unit/CombatUnitFamily';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import { GameEngine } from '../GameEngine';
import { catalogUnitFiles, readCatalogUnit } from './catalogBattle';

let mockPlantUnseededDraw = false;

jest.mock('@/utils/gameplay/hitLocation', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/hitLocation')
  >('@/utils/gameplay/hitLocation');
  return {
    ...actual,
    // The planted fault: hit locations forget the seeded dice they are handed.
    determineHitLocation: (
      ...args: Parameters<typeof actual.determineHitLocation>
    ) =>
      mockPlantUnseededDraw
        ? actual.determineHitLocation(args[0])
        : actual.determineHitLocation(...args),
    determineHitLocationFromRoll: (
      ...[arc, roll, ...rest]: Parameters<
        typeof actual.determineHitLocationFromRoll
      >
    ) =>
      actual.determineHitLocationFromRoll(
        arc,
        mockPlantUnseededDraw ? actual.roll2d6() : roll,
        ...rest,
      ),
  };
});

const PLAYS = ['live', 'auto-resolve', 'simulator'] as const;
type Play = (typeof PLAYS)[number];
const BATTLES_EACH = 7;

function catalogSide(file: string, side: GameSide): IAdaptedUnit {
  const unit = adaptUnitFromData(readCatalogUnit(file), { side, gunnery: 2 });
  if (!unit) throw new Error(`Unit did not load: ${file}`);
  // Worn armor, so a short battle reaches structure, criticals and melee.
  const worn = Object.entries(unit.armor ?? {}).map(([location, points]) => [
    location,
    Math.ceil(points / 5),
  ]);
  return { ...unit, id: side, armor: Object.fromEntries(worn) };
}

const crew = (side: GameSide, file: string): IGameUnit => ({
  id: side,
  name: file,
  side,
  unitRef: file,
  pilotRef: side,
  gunnery: 2,
  piloting: 5,
});

function battleLog(
  play: Play,
  seed: number,
  files: readonly [string, string],
): readonly IGameEvent[] {
  const sides = [GameSide.Player, GameSide.Opponent] as const;
  const [player, opponent] = sides.map((side, i) =>
    catalogSide(files[i], side),
  );
  const crews = sides.map((side, i) => crew(side, files[i]));
  const engine = new GameEngine({
    seed,
    mapRadius: 5,
    turnLimit: play === 'simulator' ? 1 : 8,
    sequencedTurns: play === 'live',
  });
  const session = engine.runToCompletion([player], [opponent], crews);
  if (play !== 'simulator') return session.events;

  const hydration = new Map(
    [player, opponent].map((unit, i) => {
      const id = `${sides[i]}-1`;
      return [
        id,
        {
          runnerUnitId: id,
          side: sides[i],
          position: { q: 0, r: i === 0 ? -2 : 2 },
          fullUnit: readCatalogUnit(files[i]),
          aiWeapons: unit.weapons,
          gunnery: 2,
          piloting: 5,
          sourceUnit: session.units[i],
        },
      ];
    }),
  );
  const runner = new SimulationRunner(
    seed,
    undefined,
    undefined,
    undefined,
    undefined,
    hydration,
  );
  return runner.run({
    seed,
    mapRadius: 5,
    turnLimit: 8,
    unitCount: { player: 1, opponent: 1 },
  }).events;
}

/** The log without the ids and clock times that belong to one run only. */
function comparable(events: readonly IGameEvent[]): string {
  const ids = new Set(events.flatMap((event) => [event.id, event.gameId]));
  return JSON.stringify(events, (key, value: unknown) =>
    key === 'timestamp' ||
    key === 'createdAt' ||
    (typeof value === 'string' && ids.has(value))
      ? undefined
      : value,
  );
}

interface ISeedCheck {
  readonly battles: number;
  readonly eventTypes: ReadonlySet<string>;
  /** Battles whose two logs differ. */
  readonly differing: readonly string[];
  /** Battles that asked `Math.random` for anything. */
  readonly unseeded: readonly string[];
}

function playTwice(play: Play, family: string, battles: number): ISeedCheck {
  const files = catalogUnitFiles(family);
  const stride = Math.floor(files.length / battles);
  const differing: string[] = [];
  const unseeded: string[] = [];
  const eventTypes = new Set<string>();
  const random = jest.spyOn(Math, 'random');
  try {
    for (let i = 0; i < battles; i++) {
      const pair = [files[i * stride], files[i * stride + 1]] as const;
      const label = `${play} seed ${i}: ${pair.join(' v ')}`;
      random.mockClear();
      const logs = [0.01, 0.99].map((value) => {
        random.mockReturnValue(value);
        const events = battleLog(play, i, pair);
        events.forEach((event) => eventTypes.add(event.type));
        return comparable(events);
      });
      if (logs[0] !== logs[1]) differing.push(label);
      if (random.mock.calls.length > 0) unseeded.push(label);
    }
  } finally {
    random.mockRestore();
  }
  return { battles, eventTypes, differing, unseeded };
}

afterEach(() => {
  mockPlantUnseededDraw = false;
});

describe.each(PLAYS)('the same seed gives the same %s battle', (play) => {
  it.each(SKIRMISH_UNIT_FAMILIES)('between %s', (family) => {
    const check = playTwice(play, family, BATTLES_EACH);

    expect(check.eventTypes).toContain(GameEventType.DamageApplied);
    expect(check.differing).toEqual([]);
    expect(check.unseeded).toEqual([]);
  });
});

it.each(PLAYS)('notices one unseeded roll planted in a %s battle', (play) => {
  mockPlantUnseededDraw = true;
  const check = playTwice(play, 'battlemechs', 2);

  expect(check.differing).not.toEqual([]);
  expect(check.unseeded).not.toEqual([]);
});
