/**
 * LocalRandomRecorder fast-path, stale-restoration, and exact-parity suite.
 *
 * Keeps permanent deterministic invariants on public contracts:
 * - O(1) fresh / O(stale depth) prefix reads measured via a test-local Proxy,
 * - explicit expected local random stamps (aiDraws, diceDraws, localBatchSize,
 *   rolls) verified by cold hydration and recoverLocalBattleRandom,
 * - multi-batch, same-length, truncated, unowned, external-previous, and
 *   intrinsic-rolls (MotiveDamaged) handling without mutating prior sessions,
 * - deferred-log generation invalidation and multi-step withValidatedCommand
 *   rollback/acceptance,
 * - exact 2v2 mid-battle continuation across multi-unit stale callers.
 *
 * @spec openspec/specs/game-session-management/spec.md
 */

import 'fake-indexeddb/auto';
import type { IWeapon } from '@/simulation/ai/types';

import { withGameState } from '@/__tests__/helpers/sessionState';
import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import {
  type ILocalRandomStamp,
  readLocalRandomStamp,
  recoverLocalBattleRandom,
} from '@/simulation/core/recoverLocalBattleRandom';
import {
  GamePhase,
  GameSide,
  LockState,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import {
  createMotiveDamagedEvent,
  createPhaseChangedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  createGameSession,
  hydrateGameSessionFromEvents,
  isOwnedGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';

import type { IAdaptedUnit } from '../types';

import { GameEngine } from '../GameEngine';
import { InteractiveSession } from '../InteractiveSession';
import { LocalRandomRecorder } from '../InteractiveSession.localRandom';

const SEED = 42;

interface IProxyReadCounts {
  indexReads: number;
  copies: number;
}

function makeAdaptedUnit(
  id: string,
  side: GameSide,
  q: number,
  r: number,
): IAdaptedUnit {
  const laser = (suffix: string): IWeapon => ({
    id: `${id}-${suffix}`,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  });
  return {
    id,
    side,
    position: { q, r },
    facing: side === GameSide.Player ? Facing.South : Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 18,
      center_torso: 62,
      left_torso: 44,
      right_torso: 44,
      left_arm: 34,
      right_arm: 34,
      left_leg: 42,
      right_leg: 42,
    },
    structure: {
      head: 6,
      center_torso: 42,
      left_torso: 28,
      right_torso: 28,
      left_arm: 22,
      right_arm: 22,
      left_leg: 28,
      right_leg: 28,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [laser('ml1'), laser('ml2')],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function makeGameUnit(id: string, name: string, side: GameSide): IGameUnit {
  return {
    id,
    name,
    side,
    unitRef: id,
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
  };
}

function buildForces(perSide: number): {
  readonly players: readonly IAdaptedUnit[];
  readonly opponents: readonly IAdaptedUnit[];
  readonly gameUnits: readonly IGameUnit[];
} {
  const indices = Array.from({ length: perSide }, (_, i) => i);
  const players = indices.map((i) =>
    makeAdaptedUnit(
      `p${i + 1}`,
      GameSide.Player,
      i - Math.floor(perSide / 2),
      -3,
    ),
  );
  const opponents = indices.map((i) =>
    makeAdaptedUnit(
      `o${i + 1}`,
      GameSide.Opponent,
      i - Math.floor(perSide / 2),
      3,
    ),
  );
  const gameUnits = indices.flatMap((i) => [
    makeGameUnit(`p${i + 1}`, `P${i + 1}`, GameSide.Player),
    makeGameUnit(`o${i + 1}`, `O${i + 1}`, GameSide.Opponent),
  ]);
  return { players, opponents, gameUnits };
}

function createLocalBaseSession(): IGameSession {
  const created = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 6,
      victoryConditions: ['elimination'],
      optionalRules: [],
      seed: SEED,
      houseRules: STANDALONE_HOUSE_RULES,
    },
    [
      makeGameUnit('p1', 'P1', GameSide.Player),
      makeGameUnit('o1', 'O1', GameSide.Opponent),
    ],
  );
  return startGame(created, GameSide.Player);
}

function nextPhaseEvent(session: IGameSession): IGameEvent {
  return createPhaseChangedEvent(
    session.id,
    session.events.length,
    1,
    GamePhase.Initiative,
    GamePhase.Movement,
  );
}

function withTrackedEvents(
  session: IGameSession,
  counts: IProxyReadCounts,
): IGameSession {
  const proxiedEvents = new Proxy(session.events, {
    get(target, prop, receiver) {
      if (prop === 'slice') {
        return (start?: number, end?: number) => {
          counts.copies += 1;
          return target.slice(start, end);
        };
      }
      if (prop === Symbol.iterator) {
        return () => {
          counts.copies += 1;
          return target[Symbol.iterator]();
        };
      }
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        counts.indexReads += 1;
      }
      return Reflect.get(target, prop, receiver) as unknown;
    },
  });
  const currentState = isOwnedGameSession(session)
    ? { ...session.currentState }
    : session.currentState;
  if (isOwnedGameSession(session)) {
    // The proxy observes the very same immutable records.
    stampFoldRevision(currentState, proxiedEvents, session.events);
  }
  return { ...session, events: proxiedEvents, currentState };
}

function drive(session: InteractiveSession, steps: number): InteractiveSession {
  for (let i = 0; i < steps && !session.isGameOver(); i++) {
    session.runAITurn(GameSide.Player);
    session.runAITurn(GameSide.Opponent);
    session.advancePhase();
  }
  return session;
}

function canonicalizeEvents(events: readonly IGameEvent[]): unknown {
  return events.map(
    ({ id: _id, timestamp: _ts, gameId: _gid, payload, ...rest }) => {
      const {
        aiDraws,
        rolls,
        diceDraws: _dice,
        localBatchSize: _size,
        ...clean
      } = payload as unknown as Record<string, unknown>;
      return {
        ...rest,
        payload:
          aiDraws === undefined && rolls !== undefined
            ? { ...clean, rolls }
            : clean,
      };
    },
  );
}

function runDeterministicBatchSequence(batchCount: number): {
  readonly calls: number;
  readonly staleCalls: number;
  readonly indexReads: number;
} {
  const ai = new SeededRandom(SEED);
  const dice = new SeededRandom(SEED);
  const recorder = new LocalRandomRecorder(ai, dice);

  const expectedAi = new SeededRandom(SEED);
  const expectedDice = new SeededRandom(SEED);
  const expectedRoller = new SeededD6Roller(expectedDice);

  let held = createLocalBaseSession();
  // Keeps each pre-batch session and its unstamped batch so every 5th batch
  // replays a deterministic 2-batch stale caller onto `heldBefore[batch - 2]`.
  const heldBefore: IGameSession[] = [];
  const unstampedBatches: IGameEvent[][] = [];
  const expectedStamps = new Map<number, ILocalRandomStamp>();

  let totalIndexReads = 0;
  let staleCalls = 0;

  for (let batch = 0; batch < batchCount; batch++) {
    heldBefore.push(held);
    const aiStep = (batch % 3) + 1;
    const diceStep = batch % 2 === 0 ? 2 : 0;
    for (let i = 0; i < aiStep; i++) {
      ai.next();
      expectedAi.next();
    }
    const expectedRolls: number[] = [];
    for (let i = 0; i < diceStep; i++) {
      recorder.d6Roller();
      expectedRolls.push(expectedRoller.rollD6());
    }

    const useStaleCaller = batch >= 2 && batch % 5 === 4;
    let candidate: IGameSession;
    if (useStaleCaller) {
      staleCalls += 1;
      candidate = heldBefore[batch - 2];
      for (const priorBatch of [
        unstampedBatches[batch - 2],
        unstampedBatches[batch - 1],
      ]) {
        for (const evt of priorBatch) {
          candidate = appendEvent(candidate, evt);
        }
      }
    } else {
      candidate = held;
    }

    const from = held.events.length;
    const batchStartEvent = nextPhaseEvent(candidate);
    candidate = appendEvent(candidate, batchStartEvent);
    const batchSecondEvent = nextPhaseEvent(candidate);
    candidate = appendEvent(candidate, batchSecondEvent);
    unstampedBatches.push([batchStartEvent, batchSecondEvent]);

    const counts: IProxyReadCounts = { indexReads: 0, copies: 0 };
    const trackedNext = withTrackedEvents(candidate, counts);
    const prevHeld = held;
    const adopted = recorder.adopt(prevHeld, trackedNext, true);

    totalIndexReads += counts.indexReads;
    expect(counts.copies).toBe(1);
    expect(isOwnedGameSession(adopted)).toBe(true);

    const expectedStamp: ILocalRandomStamp = {
      aiDraws: expectedAi.drawCount(),
      diceDraws: expectedDice.drawCount(),
      localBatchSize: 2,
      ...(expectedRolls.length > 0 ? { rolls: expectedRolls } : {}),
    };
    expectedStamps.set(from, expectedStamp);

    expect(readLocalRandomStamp(adopted.events[from].payload)).toEqual(
      expectedStamp,
    );
    expect(
      readLocalRandomStamp(adopted.events[from + 1].payload),
    ).toBeUndefined();

    // Every prior stamped slot must survive stale restoration by exact identity.
    for (const [idx, stamp] of expectedStamps) {
      if (idx < from) {
        expect(adopted.events[idx]).toBe(prevHeld.events[idx]);
      }
      expect(readLocalRandomStamp(adopted.events[idx].payload)).toEqual(stamp);
    }

    held = adopted;
  }

  const cold = hydrateGameSessionFromEvents(
    held.id,
    JSON.parse(JSON.stringify(held.events)) as IGameEvent[],
  );
  const recovered = recoverLocalBattleRandom(cold);
  expect(recovered.aiDraws).toBe(expectedAi.drawCount());
  expect(recovered.diceDraws).toBe(expectedDice.drawCount());
  expect(recovered.random.snapshot()).toBe(ai.snapshot());
  expect(recovered.dice.snapshot()).toBe(dice.snapshot());

  return {
    calls: batchCount,
    staleCalls,
    indexReads: totalIndexReads,
  };
}

describe('LocalRandomRecorder fast path and invariants', () => {
  it('scales prefix reads linearly via a local proxy while producing exact expected stamps', () => {
    const shortRun = runDeterministicBatchSequence(20);
    const longRun = runDeterministicBatchSequence(60);

    expect(shortRun.staleCalls).toBeGreaterThan(0);
    expect(longRun.staleCalls).toBeGreaterThan(shortRun.staleCalls);

    const shortReadsPerCall = shortRun.indexReads / shortRun.calls;
    const longReadsPerCall = longRun.indexReads / longRun.calls;

    // Fast path checks only the tail stamped slot + `events[from]` (2 reads on
    // fresh batches, <= 3 reads on 2-batch stale batches). A quadratic prefix
    // walk reads ~22/call at 20 batches and ~62/call at 60 batches.
    expect(longRun.indexReads).toBeLessThanOrEqual(longRun.calls * 4);
    expect(longReadsPerCall).toBeLessThanOrEqual(4);
    expect(longReadsPerCall / Math.max(1, shortReadsPerCall)).toBeLessThan(1.5);
  });

  it('restores multi-batch, same-length, truncated, and external stale prefixes without mutating prior sessions or intrinsic rolls', () => {
    const ai = new SeededRandom(SEED);
    const dice = new SeededRandom(SEED);
    const recorder = new LocalRandomRecorder(ai, dice);
    const baseSession = createLocalBaseSession();
    const openingLen = baseSession.events.length;

    let held = baseSession;
    let staleChain = baseSession;
    const snapshots: { session: IGameSession; json: string }[] = [
      { session: held, json: JSON.stringify(held.events) },
    ];
    const expectedStamps: ILocalRandomStamp[] = [];

    // 1. Multi-batch stale caller: 4 consecutive batches appending onto the
    //    same unstamped chain (Weapon/Physical AI stale-session pattern).
    for (let batch = 0; batch < 4; batch++) {
      ai.next();
      const die = recorder.d6Roller();
      staleChain = appendEvent(staleChain, nextPhaseEvent(staleChain));
      const counts: IProxyReadCounts = { indexReads: 0, copies: 0 };
      const adopted = recorder.adopt(
        held,
        withTrackedEvents(staleChain, counts),
        true,
      );

      expect(counts.copies).toBe(1);
      expect(counts.indexReads).toBeLessThanOrEqual(batch + 1);
      expect(isOwnedGameSession(adopted)).toBe(true);

      expectedStamps.push({
        aiDraws: batch + 1,
        diceDraws: batch + 1,
        localBatchSize: 1,
        rolls: [die],
      });

      for (let k = 0; k <= batch; k++) {
        const idx = openingLen + k;
        if (k < batch) {
          expect(adopted.events[idx]).toBe(held.events[idx]);
        }
        expect(readLocalRandomStamp(adopted.events[idx].payload)).toEqual(
          expectedStamps[k],
        );
        expect(adopted.currentState.turnEvents).toContain(adopted.events[idx]);
      }

      held = adopted;
      snapshots.push({ session: held, json: JSON.stringify(held.events) });
    }

    const staleChainJson = JSON.stringify(staleChain.events);

    // 2. Same-length stale caller (End-phase isGameOver pattern): restores
    //    all missing stamps and stamps nothing new.
    const sameLenRestored = recorder.adopt(held, staleChain, true);
    expect(sameLenRestored.events).toHaveLength(held.events.length);
    for (let idx = openingLen; idx < held.events.length; idx++) {
      expect(sameLenRestored.events[idx]).toBe(held.events[idx]);
    }
    expect(isOwnedGameSession(sameLenRestored)).toBe(true);

    // 3. Truncated stale caller (next.events.length < held.events.length).
    const truncatedEvents = staleChain.events.slice(0, held.events.length - 1);
    const truncatedState = { ...staleChain.currentState };
    stampFoldRevision(truncatedState, truncatedEvents);
    const truncatedRestored = recorder.adopt(
      held,
      { ...staleChain, events: truncatedEvents, currentState: truncatedState },
      false,
    );
    expect(truncatedRestored.events).toHaveLength(held.events.length - 1);
    for (let idx = openingLen; idx < truncatedRestored.events.length; idx++) {
      expect(truncatedRestored.events[idx]).toBe(held.events[idx]);
    }

    // 4. Intrinsic `rolls` guard (MotiveDamaged): never overwritten, and
    //    pending dice carry over to the next stamped batch.
    const carriedDie = recorder.d6Roller();
    const motiveEvent = createMotiveDamagedEvent(
      held.id,
      held.events.length,
      1,
      GamePhase.WeaponAttack,
      'p1',
      'minor',
      1,
      [5, 4],
    );
    const withMotive = appendEvent(held, motiveEvent);
    const afterMotive = recorder.adopt(held, withMotive, true);
    expect(afterMotive).toBe(withMotive);
    expect(
      readLocalRandomStamp(afterMotive.events[held.events.length].payload),
    ).toBeUndefined();
    expect(
      (afterMotive.events[held.events.length].payload as { rolls?: number[] })
        .rolls,
    ).toEqual([5, 4]);

    const afterMotiveNext = appendEvent(
      afterMotive,
      nextPhaseEvent(afterMotive),
    );
    const stampedAfterMotive = recorder.adopt(
      afterMotive,
      afterMotiveNext,
      true,
    );
    expect(
      readLocalRandomStamp(
        stampedAfterMotive.events[afterMotive.events.length].payload,
      ),
    ).toEqual({
      aiDraws: 4,
      diceDraws: 5,
      localBatchSize: 1,
      rolls: [carriedDie],
    });

    // 5. Unowned `next` session: still stamps events, does not mark owned.
    const unownedNext = withGameState(
      appendEvent(stampedAfterMotive, nextPhaseEvent(stampedAfterMotive)),
      (state) => ({ ...state }),
    );
    expect(isOwnedGameSession(unownedNext)).toBe(false);
    const unownedAdopted = recorder.adopt(
      stampedAfterMotive,
      unownedNext,
      true,
    );
    expect(isOwnedGameSession(unownedAdopted)).toBe(false);
    expect(
      readLocalRandomStamp(
        unownedAdopted.events[stampedAfterMotive.events.length].payload,
      ),
    ).toEqual({
      aiDraws: 4,
      diceDraws: 5,
      localBatchSize: 1,
    });

    // 6. External/unknown `previous` (not in adoptedLogs): falls back cleanly
    //    to full scan and still restores all stamps.
    const externalPrev: IGameSession = { ...held, events: [...held.events] };
    const externalRestored = recorder.adopt(externalPrev, staleChain, false);
    for (let idx = openingLen; idx < held.events.length; idx++) {
      expect(externalRestored.events[idx]).toBe(held.events[idx]);
    }

    // 7. Immutability: no prior session snapshot or caller chain was mutated.
    expect(JSON.stringify(staleChain.events)).toBe(staleChainJson);
    for (const snap of snapshots) {
      expect(JSON.stringify(snap.session.events)).toBe(snap.json);
      expect(isOwnedGameSession(snap.session)).toBe(true);
    }
  });

  it.each([false, true])(
    'restores an earlier missing stamp even when the newest stamp matches (append %s)',
    (append) => {
      const recorder = new LocalRandomRecorder(
        new SeededRandom(SEED),
        new SeededRandom(SEED),
      );
      const opening = createLocalBaseSession();
      const stale = appendEvent(opening, nextPhaseEvent(opening));
      recorder.d6Roller();
      const first = recorder.adopt(opening, stale, true);
      const held = recorder.adopt(
        first,
        appendEvent(first, nextPhaseEvent(first)),
        true,
      );
      const mixed = appendEvent(stale, held.events[3]);
      const candidate = append
        ? appendEvent(mixed, nextPhaseEvent(mixed))
        : mixed;
      const restored = recorder.adopt(held, candidate, append);

      expect(restored.events[2]).toBe(first.events[2]);
      expect(restored.events[3]).toBe(held.events[3]);
      expect(candidate.events[2]).toBe(stale.events[2]);
      expect(isOwnedGameSession(restored)).toBe(true);
      expect(recoverLocalBattleRandom(restored).diceDraws).toBe(1);
      expect(restored.currentState).toEqual(
        hydrateGameSessionFromEvents(restored.id, [...restored.events])
          .currentState,
      );
    },
  );

  it('invalidates deferred-log generations and preserves multi-step withValidatedCommand rollback', () => {
    // 1. Direct deferred-log generation invalidation: a deferred log adopted
    //    with `stamp=false` before a later stamp must NOT falsely break early
    //    if reused as `previous` after the stamp bumps generation.
    const rec = new LocalRandomRecorder(
      new SeededRandom(SEED),
      new SeededRandom(SEED),
    );
    const s0 = createLocalBaseSession();
    const u1 = appendEvent(s0, nextPhaseEvent(s0));
    const s1 = rec.adopt(s0, u1, true); // stamps index 2 (gen 1)
    const u2 = appendEvent(s1, nextPhaseEvent(s1));
    const deferred = rec.adopt(s1, u2, false); // deferred log at gen 1
    const s2 = rec.adopt(s1, deferred, true); // stamps index 3 (gen 2)
    expect(readLocalRandomStamp(s2.events[3].payload)).toEqual({
      aiDraws: 0,
      diceDraws: 0,
      localBatchSize: 1,
    });

    // Stale `next` matching `deferred[3]` (unstamped) but missing `s1[2]`:
    const staleMissingIdx2: IGameSession = {
      ...deferred,
      events: [...u1.events, deferred.events[3]],
    };
    const recoveredFromDeferred = rec.adopt(deferred, staleMissingIdx2, false);
    expect(recoveredFromDeferred.events[2]).toBe(s1.events[2]);

    // 2. Multi-step withValidatedCommand refusal + subsequent acceptance on a
    //    real 2v2 GameEngine session matches an uninterrupted reference.
    const { players, opponents, gameUnits } = buildForces(2);
    const makeLive = (): InteractiveSession =>
      drive(
        new GameEngine({
          seed: SEED,
          mapRadius: 8,
          turnLimit: 6,
        }).createInteractiveSession(players, opponents, gameUnits),
        2,
      );

    const live = makeLive();
    const beforeRefuse = live.getSession();
    const beforeRefuseJson = JSON.stringify(beforeRefuse.events);

    expect(() =>
      live.withValidatedCommand(
        () => {
          live.runAITurn(GameSide.Player);
          live.runAITurn(GameSide.Opponent);
        },
        () => {
          throw new Error('refused-batch');
        },
      ),
    ).toThrow('refused-batch');
    expect(live.getSession()).toBe(beforeRefuse);
    expect(JSON.stringify(live.getSession().events)).toBe(beforeRefuseJson);

    const acceptedEvents: IGameEvent[] = [];
    live.withValidatedCommand(
      () => {
        live.runAITurn(GameSide.Player);
        live.runAITurn(GameSide.Opponent);
      },
      (batch) => {
        acceptedEvents.push(...batch);
      },
    );
    expect(acceptedEvents.length).toBeGreaterThan(1);
    expect(
      readLocalRandomStamp(
        live.getSession().events[beforeRefuse.events.length].payload,
      )?.localBatchSize,
    ).toBe(acceptedEvents.length);
    expect(isOwnedGameSession(live.getSession())).toBe(true);

    const reference = makeLive();
    reference.withValidatedCommand(
      () => {
        reference.runAITurn(GameSide.Player);
        reference.runAITurn(GameSide.Opponent);
      },
      () => {},
    );
    expect(canonicalizeEvents(live.getSession().events)).toEqual(
      canonicalizeEvents(reference.getSession().events),
    );

    const cold = hydrateGameSessionFromEvents(
      live.getSession().id,
      JSON.parse(JSON.stringify(live.getSession().events)) as IGameEvent[],
    );
    expect(() => recoverLocalBattleRandom(cold)).not.toThrow();
  });

  it('preserves exact 2v2 mid-battle cold-reload continuation across multi-unit stale callers', () => {
    const { players, opponents, gameUnits } = buildForces(2);
    const launch = (): InteractiveSession =>
      new GameEngine({
        seed: SEED,
        mapRadius: 8,
        turnLimit: 8,
      }).createInteractiveSession(players, opponents, gameUnits);

    const mid = drive(launch(), 7);
    const midSession = mid.getSession();
    const prefix = midSession.events.length;
    const reference = drive(launch(), 13);

    const midStored = hydrateGameSessionFromEvents(
      midSession.id,
      JSON.parse(JSON.stringify(midSession.events)) as IGameEvent[],
    );
    expect(JSON.stringify(midStored.currentState)).toBe(
      JSON.stringify(midSession.currentState),
    );

    const streams = recoverLocalBattleRandom(midStored);
    expect(streams.aiDraws).toBeGreaterThan(0);
    expect(streams.diceDraws).toBeGreaterThan(4);

    const continued = InteractiveSession.fromHydratedSession(midStored, {
      random: streams.random,
      d6Roller: streams.d6Roller,
      playerUnits: players,
      opponentUnits: opponents,
      suppressOutcomePublication: true,
    });
    drive(continued, 6);

    expect(
      continued
        .getSession()
        .events.slice(prefix)
        .some((event) => readLocalRandomStamp(event.payload) !== undefined),
    ).toBe(false);
    expect(
      canonicalizeEvents(continued.getSession().events.slice(prefix)),
    ).toEqual(canonicalizeEvents(reference.getSession().events.slice(prefix)));
  });
});
