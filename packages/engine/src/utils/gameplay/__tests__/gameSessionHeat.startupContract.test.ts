import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameConfig,
  type IGameSession,
  type IGameUnit,
  type IStartupAttemptPayload,
} from '@/types/gameplay';

import type {
  HeatCriticalContext,
  HeatPhaseUnitContext,
} from '../gameSessionHeat.types';

import { buildDefaultCriticalSlotManifest } from '../criticalHitResolution';
import { type DiceRoller } from '../diceTypes';
import {
  createHeatGeneratedEvent,
  createPilotHitEvent,
  createShutdownCheckEvent,
} from '../gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  hydrateGameSessionFromEvents,
  resolveHeatPhase,
  startGame,
} from '../gameSession';
import { resolveHeatForUnit } from '../gameSessionHeat.effects';

const UNIT_ID = 'unit-1';

function makeFixedRoller(total: number, spy?: jest.Mock): DiceRoller {
  return () => {
    spy?.();
    return {
      dice: [Math.ceil(total / 2), Math.floor(total / 2)],
      total,
      isSnakeEyes: total === 2,
      isBoxcars: total === 12,
    };
  };
}

function makeSessionInPhase(phase: 'movement' | 'heat'): IGameSession {
  const config: IGameConfig = {
    mapRadius: 10,
    turnLimit: 10,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
  const units: readonly IGameUnit[] = [
    {
      id: UNIT_ID,
      name: 'Wolverine WVR-6R',
      side: GameSide.Player,
      unitRef: 'wolverine-wvr-6r',
      pilotRef: 'pilot-1',
      gunnery: 4,
      piloting: 5,
      heatSinks: 10,
    },
  ];
  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);
  session = advancePhase(session); // Movement
  if (phase === 'heat') {
    session = advancePhase(session); // WeaponAttack
    session = advancePhase(session); // PhysicalAttack
    session = advancePhase(session); // Heat
  }
  return session;
}

function makeShutdownSession(
  initialHeat: number,
  {
    phase = 'movement',
    pilotUnconscious = false,
  }: { phase?: 'movement' | 'heat'; pilotUnconscious?: boolean } = {},
): IGameSession {
  let session = makeSessionInPhase(phase);
  const currentPhase = session.currentState.phase;
  const currentTurn = session.currentState.turn;

  session = appendEvent(
    session,
    createShutdownCheckEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: currentTurn,
      phase: currentPhase,
      unitId: UNIT_ID,
      heatLevel: initialHeat,
      targetNumber: 6,
      roll: 4,
      shutdownOccurred: true,
    }),
  );

  if (initialHeat > 0) {
    session = appendEvent(
      session,
      createHeatGeneratedEvent(
        session.id,
        session.events.length,
        currentTurn,
        currentPhase,
        UNIT_ID,
        initialHeat,
        'external',
        initialHeat,
      ),
    );
  }

  if (pilotUnconscious) {
    session = appendEvent(
      session,
      createPilotHitEvent(
        session.id,
        session.events.length,
        currentTurn,
        currentPhase,
        UNIT_ID,
        1,
        1,
        'heat',
        true,
        false,
      ),
    );
  }

  return session;
}

function makeUnitContext(
  session: IGameSession,
  turn: number,
  diceRoller: DiceRoller,
): HeatPhaseUnitContext {
  return {
    unitId: UNIT_ID,
    unit: session.units[0],
    unitState: session.currentState.units[UNIT_ID],
    turn,
    hotDogTargetNumberModifier: 0,
    diceRoller,
  };
}

const DISABLED_CRITICAL_CONTEXT: HeatCriticalContext = {
  enabled: false,
  getOrSeedCriticalManifest: () => buildDefaultCriticalSlotManifest(),
  heatCriticalD6Roller: () => 4,
  maxTechCriticalLocationRoller: () => 0,
};

describe('heat-phase StartupAttempt phase/turn/sequence contract', () => {
  it('stamps GamePhase.Heat and context.turn even when currentState phase/turn differ (roll == TN and TN - 1)', () => {
    const passSession = makeShutdownSession(26, { phase: 'movement' }); // 26 - 10 HS = 16 heat -> TN 4
    expect(passSession.currentState.phase).toBe(GamePhase.Movement);
    expect(passSession.currentState.turn).toBe(1);

    const passSpy = jest.fn();
    const afterPass = resolveHeatForUnit(
      passSession,
      makeUnitContext(passSession, 4, makeFixedRoller(4, passSpy)),
      [],
      DISABLED_CRITICAL_CONTEXT,
    );

    expect(passSpy).toHaveBeenCalledTimes(1);
    const passStartups = afterPass.events.filter(
      (e) => e.type === GameEventType.StartupAttempt,
    );
    expect(passStartups).toHaveLength(1);
    const passEvent = passStartups[0];
    expect(passEvent.phase).toBe(GamePhase.Heat);
    expect(passEvent.turn).toBe(4);
    expect(passEvent.sequence).toBe(afterPass.events.indexOf(passEvent));
    expect(passEvent.payload as IStartupAttemptPayload).toEqual({
      unitId: UNIT_ID,
      targetNumber: 4,
      roll: 4,
      success: true,
    });
    expect(afterPass.currentState.units[UNIT_ID].shutdown).toBe(false);

    // Exact TN - 1 failure stays shut down and still stamps Heat + context.turn
    const failSpy = jest.fn();
    const afterFail = resolveHeatForUnit(
      passSession,
      makeUnitContext(passSession, 5, makeFixedRoller(3, failSpy)),
      [],
      DISABLED_CRITICAL_CONTEXT,
    );

    expect(failSpy).toHaveBeenCalledTimes(1);
    const failEvent = afterFail.events.find(
      (e) => e.type === GameEventType.StartupAttempt,
    );
    if (!failEvent) {
      throw new Error('Expected StartupAttempt event on failed roll');
    }
    expect(failEvent.phase).toBe(GamePhase.Heat);
    expect(failEvent.turn).toBe(5);
    expect(failEvent.sequence).toBe(afterFail.events.indexOf(failEvent));
    expect(failEvent.payload as IStartupAttemptPayload).toEqual({
      unitId: UNIT_ID,
      targetNumber: 4,
      roll: 3,
      success: false,
    });
    expect(afterFail.currentState.units[UNIT_ID].shutdown).toBe(true);
  });

  it('auto-restarts below heat 14 without rolling dice even with an unconscious pilot', () => {
    // 23 - 10 HS = 13 post-dissipation heat (< 14 -> TN 0 automatic startup)
    const session = makeShutdownSession(23, {
      phase: 'movement',
      pilotUnconscious: true,
    });
    const throwingRoller: DiceRoller = () => {
      throw new Error('diceRoller must not be called for TN 0 auto-startup');
    };

    const next = resolveHeatForUnit(
      session,
      makeUnitContext(session, 3, throwingRoller),
      [],
      DISABLED_CRITICAL_CONTEXT,
    );

    const startupEvent = next.events.find(
      (e) => e.type === GameEventType.StartupAttempt,
    );
    if (!startupEvent) {
      throw new Error('Expected StartupAttempt event on TN 0 auto-startup');
    }
    expect(startupEvent.phase).toBe(GamePhase.Heat);
    expect(startupEvent.turn).toBe(3);
    expect(startupEvent.sequence).toBe(next.events.indexOf(startupEvent));
    expect(startupEvent.payload as IStartupAttemptPayload).toEqual({
      unitId: UNIT_ID,
      targetNumber: 0,
      roll: 0,
      success: true,
    });
    expect(next.currentState.units[UNIT_ID].shutdown).toBe(false);
  });

  it('round-trips heat-phase StartupAttempt through JSON serialization and hydrateGameSessionFromEvents', () => {
    const heatSession = makeShutdownSession(26, { phase: 'heat' });
    const resolved = resolveHeatPhase(heatSession, makeFixedRoller(4));

    const roundTripped = JSON.parse(JSON.stringify(resolved)) as IGameSession;
    const rehydrated = hydrateGameSessionFromEvents(
      roundTripped.id,
      roundTripped.events,
    );

    expect(rehydrated.currentState).toEqual(resolved.currentState);
    const startupEvent = rehydrated.events.find(
      (e) => e.type === GameEventType.StartupAttempt,
    );
    expect(startupEvent).toMatchObject({
      phase: GamePhase.Heat,
      turn: resolved.currentState.turn,
      payload: {
        unitId: UNIT_ID,
        targetNumber: 4,
        roll: 4,
        success: true,
      },
    });
  });
});
