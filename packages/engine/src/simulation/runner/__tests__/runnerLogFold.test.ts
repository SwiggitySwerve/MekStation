/**
 * A battle rebuilt from the runner's log holds what the running battle held.
 * Real catalog units and the real `SimulationRunner.run`; the state is read
 * where the runner hands it on (to the next phase, to the End-phase check and
 * to the closing event) and compared with the fold of the events up to there.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IGameEvent, IGameState } from '@/types/gameplay';

import { readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';

import { InvariantRunner } from '../../invariants/InvariantRunner';
import { SimulationRunner } from '../SimulationRunner';

const mockSeen: { state: IGameState; count: number }[] = [];
let mockLog: readonly IGameEvent[] = [];

/** Note the state the runner passes on and how long its log was then. */
function mockNote(state: IGameState, events: readonly IGameEvent[]): void {
  mockLog = events;
  mockSeen.push({ state, count: events.length });
}

jest.mock('../phases', () => {
  const actual =
    jest.requireActual<
      Record<
        string,
        (options: { state: IGameState; events: IGameEvent[] }) => IGameState
      >
    >('../phases');
  return Object.fromEntries(
    Object.entries(actual).map(([name, phase]) => [
      name,
      (options: { state: IGameState; events: IGameEvent[] }) => {
        mockNote(options.state, options.events);
        return phase(options);
      },
    ]),
  );
});

jest.mock('../SimulationRunnerTerminalEvent', () => {
  const actual = jest.requireActual<
    typeof import('../SimulationRunnerTerminalEvent')
  >('../SimulationRunnerTerminalEvent');
  return {
    appendRunnerGameEndedEvent: (
      options: Parameters<typeof actual.appendRunnerGameEndedEvent>[0],
    ) => {
      mockNote(options.state, options.events);
      actual.appendRunnerGameEndedEvent(options);
    },
  };
});

const MEKS = 'battlemechs';
const ATLAS = `${MEKS}/2-star-league/standard/Atlas AS7-D`;

// No arm guns, so shooting leaves both arms free.
const HATCHETMAN = `${MEKS}/4-clan-invasion/advanced/Hatchetman HCT-5D`;

const BATTLES: readonly {
  readonly name: string;
  readonly seed: number;
  readonly units: readonly [string, string];
  readonly abilities?: readonly string[];
}[] = [
  {
    name: 'heavy heat: Black Hawk Prime against Awesome',
    seed: 3,
    units: [
      `${MEKS}/3-succession-wars/advanced/Black Hawk Prime`,
      `${MEKS}/2-star-league/standard/Awesome AWS-8Q`,
    ],
  },
  {
    name: 'hatchets: Hatchetman against Axman',
    seed: 3,
    units: [
      `${MEKS}/3-succession-wars/standard/Hatchetman HCT-3F`,
      `${MEKS}/3-succession-wars/advanced/Axman AXM-1N`,
    ],
  },
  { name: 'criticals: Atlas against Atlas', seed: 1, units: [ATLAS, ATLAS] },
  {
    name: 'kicks and punches: Atlas against Atlas',
    seed: 2,
    units: [ATLAS, ATLAS],
  },
  {
    name: 'vehicle: Demolisher against Atlas',
    seed: 1,
    units: ['vehicles/Demolisher Heavy Tank (Gauss)', ATLAS],
  },
  {
    name: 'anti-missile system: Atlas AS7-K against Atlas',
    seed: 1,
    units: [`${MEKS}/3-succession-wars/advanced/Atlas AS7-K`, ATLAS],
  },
  {
    name: 'a fall that puts a critical on a rear torso: Atlas against Atlas',
    seed: 4,
    units: [ATLAS, ATLAS],
  },
  // Seed 3 ends in the first turn, before any heat, so seed 4 stands in.
  ...[1, 2, 4].map((seed) => ({
    name: `melee pilots, seed ${seed}: Hatchetman against Hatchetman`,
    seed,
    units: [HATCHETMAN, HATCHETMAN] as const,
    abilities: ['street_fighter', 'melee_master', 'zweihander', 'bvdni'],
  })),
];

const FIELDS = [
  'weaponsFiredThisTurn',
  'damageThisPhase',
  'heat',
  'criticalSlotManifest',
  'lockState',
] as const;

function play({ seed, units: files, abilities }: (typeof BATTLES)[number]) {
  mockSeen.length = 0;
  const hydration = new Map(
    [GameSide.Player, GameSide.Opponent].flatMap((side, sideIndex) =>
      [1, 2].map((slot) => {
        const runnerUnitId = `${side}-${slot}`;
        return [
          runnerUnitId,
          {
            runnerUnitId,
            side,
            position: { q: 0, r: 0 },
            fullUnit: {
              ...readCatalogUnit(files[sideIndex]),
              ...(abilities ? { abilities } : {}),
            } as IFullUnit,
            gunnery: 4,
            piloting: 5,
          },
        ] as const;
      }),
    ),
  );
  const invariants = new InvariantRunner();
  invariants.register({
    name: 'note-turn-end',
    description: 'Notes the state checked at the end of each turn',
    severity: 'warning',
    check: (state) => {
      if (state.phase === GamePhase.End) mockNote(state, mockLog);
      return [];
    },
  });
  const result = new SimulationRunner(
    seed,
    invariants,
    undefined,
    undefined,
    undefined,
    hydration,
  ).run({
    seed,
    turnLimit: 12,
    unitCount: { player: 2, opponent: 2 },
    mapRadius: 4,
  });
  return { result, seen: [...mockSeen] };
}

/**
 * The first boundary at which each field differs. A phase that wrote no event
 * has left nothing in the log to rebuild from, so only the first state seen at
 * each log length counts.
 */
function firstDifferences(battle: (typeof BATTLES)[number]) {
  const { result, seen } = play(battle);
  const atLength = new Map<number, IGameState>();
  for (const { state, count } of seen)
    if (!atLength.has(count)) atLength.set(count, state);
  const differences: Record<string, string> = {};
  for (const [count, state] of Array.from(atLength)) {
    const log = result.events.slice(0, count);
    const fold = deriveState(result.events[0].gameId, log);
    for (const [id, unit] of Object.entries(state.units)) {
      for (const field of FIELDS) {
        const running = JSON.stringify(unit[field]);
        const rebuilt = JSON.stringify(fold.units[id][field]);
        if (running !== rebuilt)
          differences[field] ??=
            `turn ${state.turn}, ${log[log.length - 1].type}, ${id}: ` +
            `running ${running?.slice(0, 120)} rebuilt ${rebuilt?.slice(0, 120)}`;
      }
    }
  }
  return { differences, result };
}

describe('a battle rebuilt from the runner log', () => {
  it.each(BATTLES)('holds the running state: $name', (battle) => {
    const { differences, result } = firstDifferences(battle);

    expect(result.events.map((event) => event.type)).toEqual(
      expect.arrayContaining([
        GameEventType.AttackResolved,
        GameEventType.CriticalHitResolved,
        GameEventType.PhysicalAttackResolved,
        GameEventType.HeatGenerated,
        GameEventType.TurnEnded,
      ]),
    );
    expect(differences).toEqual({});
  });
});
