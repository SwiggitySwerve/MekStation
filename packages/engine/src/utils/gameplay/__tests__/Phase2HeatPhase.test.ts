/**
 * Phase 2.1 — independent heat-phase examples with controlled 2d6 rolls.
 *
 * Exercises the production heat-phase owner (`resolveHeatPhase` ->
 * gameSessionHeat.effects/sources) and the shutdown PSR owner (`resolvePSR`).
 * Each controlled roll sits on the boundary: target - 1 fails, target passes.
 *
 * Expected values come from pinned MegaMek 48fcb2f64 (goalPins.megamek in
 * config/reference-policy/derivation.json), read with
 * `git show 48fcb2f64:<path>`.
 */

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHeatPayload,
  type IShutdownCheckPayload,
  type IStartupAttemptPayload,
  PSRTrigger,
} from '@/types/gameplay';

import { buildDefaultComponentDamageState } from '../componentDamage';
import { type DiceRoller } from '../diceTypes';
import { createPilotHitEvent, createShutdownCheckEvent } from '../gameEvents';
import {
  advancePhase,
  createGameSession,
  resolveHeatPhase,
  startGame,
} from '../gameSession';
import { appendEvent } from '../gameSessionCore';
import { legHeatSinkCapacity } from '../heat';
import { createShutdownPSR, resolvePSR } from '../pilotingSkillRolls';

const UNIT_ID = 'p2-heat-unit';

function unit(overrides: Partial<IGameUnit> = {}): IGameUnit {
  return {
    id: UNIT_ID,
    name: 'Phase 2 Heat Mek',
    side: GameSide.Player,
    unitRef: 'p2-heat-mek',
    pilotRef: 'p2-heat-pilot',
    gunnery: 4,
    piloting: 5,
    heatSinks: 10,
    heatSinkType: 'single',
    ...overrides,
  };
}

function opponent(): IGameUnit {
  return {
    id: 'p2-heat-opponent',
    name: 'Opponent',
    side: GameSide.Opponent,
    unitRef: 'p2-heat-opponent',
    pilotRef: 'p2-heat-opponent-pilot',
    gunnery: 4,
    piloting: 5,
    heatSinks: 50,
  };
}

function heatPhaseSession(subject: IGameUnit = unit()): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 10,
      turnLimit: 10,
      victoryConditions: ['destruction'],
      optionalRules: [],
    },
    [subject, opponent()],
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session); // Movement
  session = advancePhase(session); // WeaponAttack
  session = advancePhase(session); // PhysicalAttack
  session = advancePhase(session); // Heat
  expect(session.currentState.phase).toBe(GamePhase.Heat);
  return session;
}

function withEvent(session: IGameSession, event: IGameEvent): IGameSession {
  return appendEvent(session, event);
}

/** Sets heat carried into the heat phase through a replayable event. */
function withHeat(session: IGameSession, heat: number): IGameSession {
  return withEvent(session, {
    id: `p2-heat-set-${session.events.length}`,
    gameId: session.id,
    sequence: session.events.length,
    timestamp: '2026-12-12T00:00:00.000Z',
    type: GameEventType.HeatGenerated,
    turn: session.currentState.turn,
    phase: GamePhase.Heat,
    actorId: UNIT_ID,
    payload: {
      unitId: UNIT_ID,
      amount: heat,
      source: 'external',
      newTotal: heat,
    },
  });
}

function withComponentHit(
  session: IGameSession,
  componentType: 'engine' | 'heat_sink',
): IGameSession {
  return withEvent(session, {
    id: `p2-heat-crit-${session.events.length}`,
    gameId: session.id,
    sequence: session.events.length,
    timestamp: '2026-12-12T00:00:00.000Z',
    type: GameEventType.CriticalHitResolved,
    turn: session.currentState.turn,
    phase: GamePhase.Heat,
    actorId: UNIT_ID,
    payload: {
      unitId: UNIT_ID,
      location: 'center_torso',
      slotIndex: session.events.length,
      componentType,
      componentName: componentType,
      effect: `${componentType}_hit`,
      destroyed: false,
    },
  });
}

function withShutDown(session: IGameSession): IGameSession {
  return withEvent(
    session,
    createShutdownCheckEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      phase: GamePhase.Heat,
      unitId: UNIT_ID,
      heatLevel: 30,
      targetNumber: Infinity,
      roll: 0,
      shutdownOccurred: true,
    }),
  );
}

function withUnconsciousPilot(session: IGameSession): IGameSession {
  return withEvent(
    session,
    createPilotHitEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      GamePhase.Heat,
      UNIT_ID,
      1,
      1,
      'head_hit',
      true,
      false,
    ),
  );
}

/** Controlled 2d6 sequence; records how many rolls the resolver consumed. */
function controlledRolls(totals: readonly number[]): DiceRoller & {
  calls: () => number;
} {
  let index = 0;
  const roller: DiceRoller = () => {
    const total = totals[Math.min(index, totals.length - 1)];
    index += 1;
    const first = Math.min(6, Math.max(1, total - 1));
    return {
      dice: [first, total - first],
      total,
      isSnakeEyes: total === 2,
      isBoxcars: total === 12,
    };
  };
  return Object.assign(roller, { calls: () => index });
}

function eventsAfter(before: IGameSession, after: IGameSession) {
  return after.events
    .slice(before.events.length)
    .filter((event) => event.actorId === UNIT_ID);
}

function payloadsOf<T>(
  before: IGameSession,
  after: IGameSession,
  type: GameEventType,
): T[] {
  return eventsAfter(before, after)
    .filter((event) => event.type === type)
    .map((event) => event.payload as T);
}

describe('Phase 2.1 heat applied vs removed', () => {
  // HeatResolver.java:503-566: heat += buildup; toSink = min(capacity, heat);
  // Mek.java:2369-2373: single sink 1, double sink 2; destroyed sinks count 0.
  it('ten single sinks remove 10 from 25', () => {
    const before = withHeat(heatPhaseSession(), 25);
    const after = resolveHeatPhase(before, controlledRolls([12]));
    expect(after.currentState.units[UNIT_ID].heat).toBe(15);
  });

  it('ten double sinks with two destroyed remove 16 from 25', () => {
    let before = withHeat(
      heatPhaseSession(unit({ heatSinkType: 'double' })),
      25,
    );
    before = withComponentHit(before, 'heat_sink');
    before = withComponentHit(before, 'heat_sink');
    const after = resolveHeatPhase(before, controlledRolls([12]));
    expect(after.currentState.units[UNIT_ID].heat).toBe(9);
  });

  // Mek.java:2242-2254: +5 per engine critical while the engine is running.
  it('one engine hit adds 5 before sinks remove heat', () => {
    let before = withHeat(heatPhaseSession(unit({ heatSinks: 0 })), 10);
    before = withComponentHit(before, 'engine');
    const after = resolveHeatPhase(before, controlledRolls([12]));
    const generated = payloadsOf<IHeatPayload>(
      before,
      after,
      GameEventType.HeatGenerated,
    );
    expect(generated).toEqual([
      expect.objectContaining({
        amount: 5,
        source: 'engine_hit',
        newTotal: 15,
      }),
    ]);
    expect(after.currentState.units[UNIT_ID].heat).toBe(15);
  });

  // HeatResolver.java:565-566: dissipation never takes heat below 0.
  it('dissipation stops at 0 (control)', () => {
    const before = withHeat(heatPhaseSession(), 4);
    const after = resolveHeatPhase(before, controlledRolls([12]));
    expect(after.currentState.units[UNIT_ID].heat).toBe(0);
  });

  it('the injected shutdown and engine hit replay into state (precondition)', () => {
    let before = withHeat(heatPhaseSession(unit({ heatSinks: 0 })), 10);
    before = withShutDown(before);
    before = withComponentHit(before, 'engine');
    expect(before.currentState.units[UNIT_ID].shutdown).toBe(true);
    expect(before.currentState.units[UNIT_ID].componentDamage?.engineHits).toBe(
      1,
    );
  });

  // Mek.java:2247 adds engine-critical heat only when
  // !isShutDown().
  it('a shut-down engine with one hit adds no engine heat', () => {
    let before = withHeat(heatPhaseSession(unit({ heatSinks: 0 })), 10);
    before = withShutDown(before);
    before = withComponentHit(before, 'engine');
    const after = resolveHeatPhase(before, controlledRolls([12]));
    expect(
      payloadsOf<IHeatPayload>(before, after, GameEventType.HeatGenerated),
    ).toEqual([]);
  });

  // Mek.java:2408-2429: a Mek in depth 2+ water (or prone in
  // water) adds all its heat capacity, capped at 6. Ten single sinks -> +6.
  it('the water-depth option reaches dissipation (precondition only)', () => {
    const before = withHeat(heatPhaseSession(), 25);
    const after = resolveHeatPhase(before, controlledRolls([12]), {
      getWaterDepth: () => 2,
    });
    expect(after.currentState.units[UNIT_ID].heat).toBeLessThan(15);
  });

  // Mek.java:2431-2447 at 48fcb2f64 counts working leg mounts only.
  it.each([
    ['working', false, false, 1],
    ['destroyed', true, false, 0],
    ['breached', false, true, 0],
  ] as const)(
    'counts a %s leg sink once and ignores the torso in shallow water',
    (_name, destroyed, breached, bonus) => {
      const sink = {
        componentType: 'heat_sink',
        componentName: 'Heat Sink',
        slotIndex: 4,
        destroyed: false,
      } as const;
      const before = withHeat(
        heatPhaseSession(
          unit({
            criticalSlotManifest: {
              left_leg: [{ ...sink, destroyed, breached }],
              right_leg: [],
              left_torso: [sink],
            },
          }),
        ),
        22,
      );
      const after = resolveHeatPhase(before, controlledRolls([12]), {
        getWaterDepth: () => 1,
      });
      expect(after.currentState.units[UNIT_ID].heat).toBe(22 - 10 - bonus);
    },
  );

  it('depth-2 water adds min(capacity, 6) dissipation', () => {
    const before = withHeat(heatPhaseSession(), 25);
    const after = resolveHeatPhase(before, controlledRolls([12]), {
      getWaterDepth: () => 2,
    });
    expect(after.currentState.units[UNIT_ID].heat).toBe(25 - 10 - 6);
  });

  it('uses only working double sinks for the submerged bonus', () => {
    const damaged = withComponentHit(
      heatPhaseSession(unit({ heatSinks: 3, heatSinkType: 'double' })),
      'heat_sink',
    );
    const after = resolveHeatPhase(
      withHeat(damaged, 15),
      controlledRolls([12]),
      {
        getWaterDepth: () => 2,
      },
    );
    expect(after.currentState.units[UNIT_ID].heat).toBe(15 - 4 - 4);
  });
});

describe('Phase 2.1 shutdown with controlled rolls', () => {
  // HeatShutdownTargets.java:77-80 (avoid 6 at heat 18) and
  // HeatResolver.java:717-751: roll >= target avoids; failure shuts down and
  // queues the reactor-shutdown PSR.
  it('heat 18: a roll of 5 shuts down and queues the PSR', () => {
    const before = withHeat(heatPhaseSession(unit({ heatSinks: 0 })), 18);
    const after = resolveHeatPhase(before, controlledRolls([5]));
    expect(
      payloadsOf<IShutdownCheckPayload>(
        before,
        after,
        GameEventType.ShutdownCheck,
      ),
    ).toEqual([
      expect.objectContaining({
        targetNumber: 6,
        roll: 5,
        shutdownOccurred: true,
      }),
    ]);
    expect(after.currentState.units[UNIT_ID].shutdown).toBe(true);
    expect(
      eventsAfter(before, after).filter(
        (event) => event.type === GameEventType.PSRTriggered,
      ),
    ).toHaveLength(1);
  });

  it('heat 18: a roll of 6 avoids shutdown and queues no PSR', () => {
    const before = withHeat(heatPhaseSession(unit({ heatSinks: 0 })), 18);
    const after = resolveHeatPhase(before, controlledRolls([6]));
    expect(after.currentState.units[UNIT_ID].shutdown).toBe(false);
    expect(
      eventsAfter(before, after).filter(
        (event) => event.type === GameEventType.PSRTriggered,
      ),
    ).toHaveLength(0);
  });

  // HeatResolver.java:125-127 + HeatShutdownTargets.java:143-147.
  it('Hot Dog at heat 18: a roll of 5 avoids shutdown', () => {
    const before = withHeat(
      heatPhaseSession(unit({ heatSinks: 0, abilities: ['hot_dog'] })),
      18,
    );
    const after = resolveHeatPhase(before, controlledRolls([5]));
    expect(
      payloadsOf<IShutdownCheckPayload>(
        before,
        after,
        GameEventType.ShutdownCheck,
      ),
    ).toEqual([
      expect.objectContaining({ targetNumber: 5, shutdownOccurred: false }),
    ]);
    expect(after.currentState.units[UNIT_ID].shutdown).toBe(false);
  });

  // HeatResolver.java:693-704: at 30 the unit shuts down without rolling.
  it('heat 30 shuts down without consuming a roll', () => {
    const before = withHeat(heatPhaseSession(unit({ heatSinks: 0 })), 30);
    const roller = controlledRolls([12]);
    const after = resolveHeatPhase(before, roller);
    expect(after.currentState.units[UNIT_ID].shutdown).toBe(true);
    expect(roller.calls()).toBe(0);
  });

  it('heat 13 makes no shutdown check (control)', () => {
    const before = withHeat(heatPhaseSession(unit({ heatSinks: 0 })), 13);
    const roller = controlledRolls([2]);
    const after = resolveHeatPhase(before, roller);
    expect(payloadsOf(before, after, GameEventType.ShutdownCheck)).toHaveLength(
      0,
    );
    expect(roller.calls()).toBe(0);
  });

  // HeatResolver.java:706-712: with an inactive crew the
  // unit shuts down automatically at 14-29 without rolling.
  it('the injected pilot hit leaves the pilot unconscious (precondition)', () => {
    const before = withUnconsciousPilot(
      withHeat(heatPhaseSession(unit({ heatSinks: 0 })), 18),
    );
    expect(before.currentState.units[UNIT_ID].pilotConscious).toBe(false);
    expect(before.currentState.units[UNIT_ID].heat).toBe(18);
  });

  it('an unconscious pilot at heat 18 shuts down without a roll', () => {
    let before = withHeat(heatPhaseSession(unit({ heatSinks: 0 })), 18);
    before = withUnconsciousPilot(before);
    const roller = controlledRolls([12]);
    const after = resolveHeatPhase(before, roller);
    expect(after.currentState.units[UNIT_ID].shutdown).toBe(true);
    expect(roller.calls()).toBe(0);
  });
});

describe('Phase 2.1 restart with controlled rolls', () => {
  // HeatResolver.java:644-660 + HeatShutdownTargets.java:116-120: restart
  // rolls 2d6 against the plain avoid number at the post-dissipation heat.
  it('heat 18 after sinks: a roll of 5 stays down, a roll of 6 restarts', () => {
    const shut = withShutDown(withHeat(heatPhaseSession(), 28));

    const failed = resolveHeatPhase(shut, controlledRolls([5]));
    expect(
      payloadsOf<IStartupAttemptPayload>(
        shut,
        failed,
        GameEventType.StartupAttempt,
      ),
    ).toEqual([
      expect.objectContaining({ targetNumber: 6, roll: 5, success: false }),
    ]);
    expect(failed.currentState.units[UNIT_ID].shutdown).toBe(true);

    const restarted = resolveHeatPhase(shut, controlledRolls([6]));
    expect(restarted.currentState.units[UNIT_ID].shutdown).toBe(false);
    // HeatResolver.java:692 — no shutdown check in the phase of a restart.
    expect(
      payloadsOf(shut, restarted, GameEventType.ShutdownCheck),
    ).toHaveLength(0);
  });

  // HeatResolver.java:630-635: below 14 the unit restarts without a roll.
  it('heat 13 after sinks restarts automatically without a roll', () => {
    const shut = withShutDown(withHeat(heatPhaseSession(), 23));
    const roller = controlledRolls([2]);
    const after = resolveHeatPhase(shut, roller);
    expect(after.currentState.units[UNIT_ID].heat).toBe(13);
    expect(after.currentState.units[UNIT_ID].shutdown).toBe(false);
    expect(roller.calls()).toBe(0);
  });

  // HeatResolver.java:637-640: a required roll with an inactive crew fails.
  it('an unconscious pilot cannot restart at heat 18 (control)', () => {
    let shut = withShutDown(withHeat(heatPhaseSession(), 28));
    shut = withUnconsciousPilot(shut);
    const roller = controlledRolls([12]);
    const after = resolveHeatPhase(shut, roller);
    expect(after.currentState.units[UNIT_ID].shutdown).toBe(true);
    expect(roller.calls()).toBe(0);
  });

  // HeatResolver.java:626: no restart attempt while heat is 30+.
  it('heat 30 after sinks makes no restart attempt', () => {
    const shut = withShutDown(
      withHeat(heatPhaseSession(unit({ heatSinks: 0 })), 30),
    );
    const after = resolveHeatPhase(shut, controlledRolls([12]));
    expect(payloadsOf(shut, after, GameEventType.StartupAttempt)).toHaveLength(
      0,
    );
    expect(after.currentState.units[UNIT_ID].shutdown).toBe(true);
  });
});

describe('Phase 2.1 reactor-shutdown PSR', () => {
  // HeatResolver.java:700/746 queue
  // `new PilotingRollData(id, 3, "reactor shutdown")`; TWGameManager.java:
  // 18399-18401 appends it to the base piloting roll, and TargetRoll.java:85
  // + 276-293 treat that 3 as a modifier. Piloting 5 -> target 8.
  const resolveShutdownPsr = (
    pilotingSkill: number,
    dice: [number, number],
  ) => {
    const psr = createShutdownPSR(UNIT_ID);
    let i = 0;
    return resolvePSR({
      pilotingSkill,
      psr,
      componentDamage: buildDefaultComponentDamageState(),
      pilotWounds: 0,
      diceRoller: () => dice[i++ % 2],
    });
  };

  it('the queued PSR carries the shutdown trigger and the roll is consumed (precondition)', () => {
    expect(createShutdownPSR(UNIT_ID).reasonCode).toBe(PSRTrigger.Shutdown);
    expect(resolveShutdownPsr(5, [3, 4]).roll).toBe(7);
  });

  it('targets piloting + 3: piloting 5 fails on 7', () => {
    const result = resolveShutdownPsr(5, [3, 4]);
    expect(result.targetNumber).toBe(8);
    expect(result.passed).toBe(false);
  });
});

// MegaMek 48fcb2f64 Mek.java:2431-2447. A destroyed critical disables the whole mount.
it('distinguishes unknown leg placement from zero, including a damaged quad double sink', () => {
  const sink = {
    componentType: 'heat_sink',
    componentName: 'Double Heat Sink',
    slotIndex: 4,
    destroyed: false,
  } as const;
  const quad = {
    isQuad: true,
    heatSinkType: 'double',
    destroyedLocations: [],
  } as const;
  const cells = [sink, { ...sink, slotIndex: 5 }];
  expect(legHeatSinkCapacity(quad)).toBeUndefined();
  expect(legHeatSinkCapacity(quad, { left_arm: cells })).toBe(2);
  expect(
    legHeatSinkCapacity(quad, {
      left_arm: [sink, { ...sink, slotIndex: 5, destroyed: true }],
    }),
  ).toBe(0);
  expect(
    legHeatSinkCapacity(
      { ...quad, destroyedLocations: ['left_arm'] },
      { left_arm: cells },
    ),
  ).toBe(0);
  expect(
    legHeatSinkCapacity({ ...quad, isQuad: false }, { left_arm: cells }),
  ).toBeUndefined();
});
