/**
 * A new local GameEngine battle, reloaded from its real browser match log,
 * continues exactly as the uninterrupted battle does: the same next dice, the
 * same AI decisions, the same events, state and persisted log.
 *
 * The uninterrupted reference and the reloaded battle share a seed and the
 * same driver; only the reloaded one goes through cold recovery
 * (`persistInteractiveLaunchRecoveryLog` + live event persistence ->
 * `recoverInteractiveSession`). Ids and wall-clock fields are normalized.
 */

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';

jest.mock('@/engine/adapters/CompendiumAdapter', () => {
  const mockAdaptUnit = jest.fn();
  return { adaptUnit: mockAdaptUnit, __mockAdaptUnit: mockAdaptUnit };
});

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
    writable: true,
    configurable: true,
  });
}

import type { IAdaptedUnit } from '@/engine/types';
import type { IWeapon } from '@/simulation/ai/types';

import { GameEngine } from '@/engine/GameEngine';
import {
  type InteractiveSession,
  recoverInteractiveSession,
} from '@/engine/InteractiveSession';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { matchLogStorage } from '@/lib/p2p/matchLogStorage';
import {
  GameEventType,
  GameSide,
  LockState,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const mockAdaptUnit = (
  require('@/engine/adapters/CompendiumAdapter') as {
    __mockAdaptUnit: jest.Mock;
  }
).__mockAdaptUnit;

const SEED = 42;
const TURN_LIMIT = 6;

function weapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function adapted(id: string, side: GameSide): IAdaptedUnit {
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: 0, r: -3 } : { q: 0, r: 3 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [weapon(`${id}-ml`), weapon(`${id}-ml2`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

const gameUnits: readonly IGameUnit[] = [
  {
    id: 'p1',
    name: 'P',
    side: GameSide.Player,
    unitRef: 'p1',
    pilotRef: 'pp',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: 'o1',
    name: 'O',
    side: GameSide.Opponent,
    unitRef: 'o1',
    pilotRef: 'po',
    gunnery: 4,
    piloting: 5,
  },
];

async function launch(): Promise<InteractiveSession> {
  const live = new GameEngine({
    seed: SEED,
    mapRadius: 6,
    turnLimit: TURN_LIMIT,
  }).createInteractiveSession(
    [adapted('p1', GameSide.Player)],
    [adapted('o1', GameSide.Opponent)],
    gameUnits,
  );
  await persistInteractiveLaunchRecoveryLog(live.getSession());
  return live;
}

/** One driver step: both sides' AI (a no-op outside their phases), then advance. */
function step(session: InteractiveSession): void {
  session.runAITurn(GameSide.Player);
  session.runAITurn(GameSide.Opponent);
  session.advancePhase();
}

function drive(session: InteractiveSession, steps: number): void {
  for (let i = 0; i < steps && !session.isGameOver(); i++) step(session);
}

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await matchLogStorage.flushPendingWrites();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

const WALL_CLOCK = new Set(['timestamp', 'createdAt', 'updatedAt', 'savedAt']);

function normalize(value: unknown, matchId: string): unknown {
  return JSON.parse(
    JSON.stringify(value, (key, field: unknown) =>
      WALL_CLOCK.has(key) ? undefined : field,
    )
      .split(matchId)
      .join('MATCH'),
  );
}

/** State with each event id (a per-run UUID) named by its sequence. */
function stateOf(session: InteractiveSession): unknown {
  const { id, events: log } = session.getSession();
  let text = JSON.stringify(normalize(session.getState(), id));
  for (const event of log)
    text = text.split(event.id).join(`EVENT-${event.sequence}`);
  return JSON.parse(text);
}

/** Event ids are per-run UUIDs; every other envelope and payload field is compared. */
const events = (session: InteractiveSession): readonly unknown[] =>
  withoutEventIds(session.getSession().events);

function withoutEventIds(log: readonly IGameEvent[]): readonly unknown[] {
  return log.map(({ id: _id, ...rest }) => rest);
}

describe('local GameEngine battle reload continuation', () => {
  beforeEach(() => {
    matchLogStorage.close();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: new IDBFactory(),
      writable: true,
      configurable: true,
    });
    mockAdaptUnit.mockReset();
    mockAdaptUnit.mockImplementation(
      async (unitRef: string, options: { side: GameSide }) =>
        adapted(unitRef, options.side),
    );
  });

  afterEach(() => matchLogStorage.close());

  it('every step boundary and mid-phase point resumes the next commands exactly', async () => {
    const reference = await launch();
    let referenceSteps = 0;
    for (; !reference.isGameOver(); referenceSteps++) step(reference);
    const referenceId = reference.getSession().id;
    const referenceEvents = events(reference);
    let reloads = 0;
    for (let steps = 0; steps < referenceSteps; steps++) {
      for (const midPhase of [false, true]) {
        const live = await launch();
        const matchId = live.getSession().id;
        drive(live, steps);
        if (live.isGameOver()) continue;
        if (midPhase) live.runAITurn(GameSide.Player);
        await settle();
        const prefix = events(live).length;
        const resumed = await recoverInteractiveSession(matchId);
        reloads += 1;
        expect(stateOf(resumed)).toEqual(stateOf(live));
        if (midPhase) {
          resumed.runAITurn(GameSide.Opponent);
          resumed.advancePhase();
        }
        drive(resumed, 2);
        const end = events(resumed).length;
        expect(normalize(events(resumed).slice(prefix), matchId)).toEqual(
          normalize(referenceEvents.slice(prefix, end), referenceId),
        );
      }
    }
    expect(reloads).toBeGreaterThan(20);
    // About 25 s in the hosted coverage job, 34 s on a slow runner.
  }, 120_000);

  it('reloads twice mid-battle and continues the uninterrupted battle exactly', async () => {
    const reference = await launch();
    drive(reference, 400);
    await settle();
    expect(reference.isGameOver()).toBe(true);
    const referenceId = reference.getSession().id;
    const referenceEvents = events(reference);

    const live = await launch();
    const matchId = live.getSession().id;
    const firstReload = 7;
    drive(live, firstReload);
    await settle();
    const firstPrefix = events(live).length;
    const initiatives = live
      .getSession()
      .events.filter((event) => event.type === GameEventType.InitiativeRolled);
    expect(initiatives.length).toBeGreaterThan(1);

    const resumed = await recoverInteractiveSession(matchId);
    expect(stateOf(resumed)).toEqual(stateOf(live));
    drive(resumed, 9);
    await settle();
    const secondPrefix = events(resumed).length;
    expect(secondPrefix).toBeGreaterThan(firstPrefix);
    // The first command after the reload: same events, dice and AI choices.
    expect(
      normalize(events(resumed).slice(firstPrefix, secondPrefix), matchId),
    ).toEqual(
      normalize(referenceEvents.slice(firstPrefix, secondPrefix), referenceId),
    );

    const resumedAgain = await recoverInteractiveSession(matchId);
    drive(resumedAgain, 400);
    await settle();
    expect(resumedAgain.isGameOver()).toBe(true);
    expect(normalize(events(resumedAgain), matchId)).toEqual(
      normalize(referenceEvents, referenceId),
    );
    expect(stateOf(resumedAgain)).toEqual(stateOf(reference));
    expect(
      normalize(
        withoutEventIds(await matchLogStorage.getEventsForMatch(matchId)),
        matchId,
      ),
    ).toEqual(
      normalize(
        withoutEventIds(await matchLogStorage.getEventsForMatch(referenceId)),
        referenceId,
      ),
    );
  });
});
