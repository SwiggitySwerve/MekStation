/**
 * `add-sp-combat-determinism` task 2.2 — persistence round-trip proof
 * for design D3 / risk R2.
 *
 * D3 persists the GameEngine's resolved seed onto `IGameConfig.seed` so
 * recovery (D4) can re-seed deterministically. That contract is only
 * honest if the seed actually survives the real persistence boundary —
 * `GameCreated` event -> `MatchLogStorage` (IndexedDB) -> event-log
 * read-back -> `hydrateGameSessionFromEvents`. R2 calls out the exact
 * failure this guards against. This suite uses MatchLogStorage backed
 * by fake-indexeddb, including earlier openings that lack a seed.
 */

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';

// Recovery's `fromSessionAsync` re-derives adapted units via
// `adaptUnit` (`CompendiumAdapter`). Mocked so the test is deterministic
// and doesn't depend on the on-disk catalog — same pattern as
// `InteractiveSession.recovery.test.ts`.
jest.mock('@/engine/adapters/CompendiumAdapter', () => {
  const mockAdaptUnit = jest.fn();
  return {
    adaptUnit: mockAdaptUnit,
    __mockAdaptUnit: mockAdaptUnit,
  };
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
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { hydrateRecoverableSessionFromMatchLog } from '@/engine/InteractiveSession.persistence';
import { MatchLogStorage } from '@/lib/p2p/matchLogStorage';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameSide,
  LockState,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import {
  hydrateGameSessionFromEvents,
  startGame,
} from '@/utils/gameplay/gameSession';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const adapterModule = require('@/engine/adapters/CompendiumAdapter') as {
  __mockAdaptUnit: jest.Mock;
};
const mockAdaptUnit = adapterModule.__mockAdaptUnit;

function installFreshIndexedDB(): void {
  Object.defineProperty(globalThis, 'indexedDB', {
    value: new IDBFactory(),
    writable: true,
    configurable: true,
  });
}

function makeWeapon(id: string): IWeapon {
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

function makeAdaptedUnit(id: string, side: GameSide): IAdaptedUnit {
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: 0, r: -2 } : { q: 0, r: 2 },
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
    weapons: [makeWeapon(`${id}-medium-laser`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function makeGameUnits(): readonly IGameUnit[] {
  return [
    {
      id: 'player-1',
      name: 'Atlas',
      side: GameSide.Player,
      unitRef: 'player-1',
      pilotRef: 'pilot-player',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: 'opponent-1',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'opponent-1',
      pilotRef: 'pilot-opponent',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

function historicalSession(
  version: 1 | 2 | 'absent',
  seed?: number,
): IGameSession {
  const id = 'historical-seed-roundtrip';
  const opening = historicalBattleOpening(
    id,
    {
      mapRadius: 6,
      turnLimit: 4,
      victoryConditions: ['elimination'],
      optionalRules: [],
      ...(seed === undefined ? {} : { seed }),
    },
    makeGameUnits(),
    version,
  );
  return startGame(
    hydrateGameSessionFromEvents(id, [opening]),
    GameSide.Player,
  );
}

describe('InteractiveSession seed persistence round-trip (add-sp-combat-determinism R2)', () => {
  let storage: MatchLogStorage;

  beforeEach(() => {
    installFreshIndexedDB();
    storage = new MatchLogStorage({
      dbName: 'seed-persistence-round-trip-test',
      now: () => '2026-07-10T00:00:00.000Z',
    });
    mockAdaptUnit.mockReset();
    mockAdaptUnit.mockImplementation(
      async (
        unitRef: string,
        options: { side: GameSide } = { side: GameSide.Player },
      ) => makeAdaptedUnit(unitRef, options.side),
    );
  });

  afterEach(() => {
    storage.close();
  });

  it.each([undefined, 1, 2] as const)(
    'preserves retained producer stamp %s through real storage and recovery without backfill',
    async (version) => {
      const source = historicalSession(version ?? 'absent', 42);
      const imported = source.events;
      expect(imported[0].payload).not.toHaveProperty('config.houseRules');
      expect(imported[0].payload).toHaveProperty('config.seed', 42);
      const bytes = JSON.stringify(imported);
      for (const event of imported) await storage.appendEvent(source.id, event);
      const storedBytes = JSON.stringify(
        await storage.getEventsForMatch(source.id),
      );
      expect(storedBytes).toBe(bytes); // Exact input-to-IndexedDB bytes, no normalization.
      const hydrated = await hydrateRecoverableSessionFromMatchLog(
        source.id,
        storage,
      );
      // The replay parser returns a canonical JSON image with its own key order.
      // Verify content across that boundary, then preserve its bytes through adoption.
      expect(hydrated.events).toEqual(imported);
      const gatedBytes = JSON.stringify(hydrated.events);
      const recovered = await InteractiveSession.fromSessionAsync(hydrated);
      expect(JSON.stringify(recovered.getSession().events)).toBe(gatedBytes);
      expect(
        Object.hasOwn(
          recovered.getSession().events[0].payload,
          'replayFidelityVersion',
        ),
      ).toBe(version !== undefined);
      expect(JSON.stringify(await storage.getEventsForMatch(source.id))).toBe(
        bytes,
      );
    },
  );

  async function verifyRecordedSeed(
    session: IGameSession,
    seed: number,
  ): Promise<void> {
    expect(session.events[0].payload).toHaveProperty(
      'replayFidelityVersion',
      3,
    );
    expect(session.events[0].payload).toHaveProperty('config.seed', seed);
    expect(session.config.seed).toBe(seed);
    for (const event of session.events)
      await storage.appendEvent(session.id, event);
    const hydrated = await hydrateRecoverableSessionFromMatchLog(
      session.id,
      storage,
    );
    expect(hydrated.config.seed).toBe(seed);
    const recovered = await InteractiveSession.fromSessionAsync(hydrated);
    expect(recovered.getSession().config.seed).toBe(seed);
  }

  it('preserves the GameEngine seed through IndexedDB, hydration and recovery', async () => {
    const seed = 918273;
    const engine = new GameEngine({ seed, mapRadius: 6, turnLimit: 4 });
    const source = engine.createInteractiveSession(
      [makeAdaptedUnit('player-1', GameSide.Player)],
      [makeAdaptedUnit('opponent-1', GameSide.Opponent)],
      makeGameUnits(),
    );
    await verifyRecordedSeed(source.getSession(), seed);
  });

  it('records the supplied generator state when a new session omits its explicit seed', async () => {
    const source = new InteractiveSession(
      6,
      4,
      new SeededRandom(1),
      createMinimalGrid(6),
      [makeAdaptedUnit('player-1', GameSide.Player)],
      [makeAdaptedUnit('opponent-1', GameSide.Opponent)],
      makeGameUnits(),
    );
    await verifyRecordedSeed(source.getSession(), 1);
  });

  it('round-trips a historical opening without a seed without backfilling it', async () => {
    const sourceSession = historicalSession(2);
    expect(sourceSession.config.seed).toBeUndefined();

    const matchId = sourceSession.id;
    await Promise.all(
      sourceSession.events.map((event) => storage.appendEvent(matchId, event)),
    );

    const hydrated = await hydrateRecoverableSessionFromMatchLog(
      matchId,
      storage,
    );
    expect(hydrated.config.seed).toBeUndefined();

    const recovered = await InteractiveSession.fromSessionAsync(hydrated);
    expect(recovered.getSession().config.seed).toBeUndefined();
  });
});
