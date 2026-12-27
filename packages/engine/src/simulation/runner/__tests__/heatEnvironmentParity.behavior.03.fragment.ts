import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IPilotHitPayload,
} from '@/types/gameplay';
import { resolveHeatPhase } from '@/utils/gameplay/gameSession';

import { SeededRandom } from '../../core/SeededRandom';
import { runHeatPhase } from '../phases/postCombat';
import {
  rollSeven,
  createScriptedDiceRoller,
  createInteractiveHeatSession,
  createRunnerUnit,
  createRunnerHeatState,
  withInteractiveUnit,
} from './heatEnvironmentParity.behavior.test-helpers';

describe('heat environment runner/interactive parity boundaries', () => {
  it('applies optional MaxTech heat pilot wounds and Hot Dog relief in both heat resolvers', () => {
    const interactiveBase = resolveHeatPhase(
      withInteractiveUnit(createInteractiveHeatSession(), 'player-1', {
        heat: 42,
      }),
      rollSeven,
      { maxTechHeatScale: true },
    );
    const interactiveHotDog = resolveHeatPhase(
      withInteractiveUnit(createInteractiveHeatSession(), 'player-1', {
        heat: 42,
        abilities: ['hot_dog'],
      }),
      rollSeven,
      { maxTechHeatScale: true },
    );
    const interactiveBasePilotHits = interactiveBase.events.filter(
      (event) =>
        event.type === GameEventType.PilotHit &&
        event.actorId === 'player-1' &&
        event.phase === GamePhase.Heat,
    );
    const interactiveHotDogPilotHits = interactiveHotDog.events.filter(
      (event) =>
        event.type === GameEventType.PilotHit &&
        event.actorId === 'player-1' &&
        event.phase === GamePhase.Heat,
    );

    const runnerBaseEvents: IGameEvent[] = [];
    const runnerHotDogEvents: IGameEvent[] = [];
    const runnerBase = runHeatPhase({
      state: createRunnerHeatState(
        createRunnerUnit({
          heat: 32,
          heatSinks: 0,
        }),
      ),
      events: runnerBaseEvents,
      gameId: 'heat-environment-parity-test',
      random: new SeededRandom(2),
      maxTechHeatScale: true,
    });
    const runnerHotDog = runHeatPhase({
      state: createRunnerHeatState(
        createRunnerUnit({
          heat: 32,
          heatSinks: 0,
          abilities: ['hot_dog'],
        }),
      ),
      events: runnerHotDogEvents,
      gameId: 'heat-environment-parity-test',
      random: new SeededRandom(2),
      maxTechHeatScale: true,
    });
    const runnerBasePilotHits = runnerBaseEvents.filter(
      (event) =>
        event.type === GameEventType.PilotHit &&
        event.actorId === 'player-1' &&
        event.phase === GamePhase.Heat,
    );
    const runnerHotDogPilotHits = runnerHotDogEvents.filter(
      (event) =>
        event.type === GameEventType.PilotHit &&
        event.actorId === 'player-1' &&
        event.phase === GamePhase.Heat,
    );

    expect(interactiveBasePilotHits).toHaveLength(1);
    expect(
      interactiveBasePilotHits[0].payload as IPilotHitPayload,
    ).toMatchObject({
      unitId: 'player-1',
      wounds: 1,
      totalWounds: 1,
      source: 'heat',
    });
    expect(interactiveBase.currentState.units['player-1'].pilotWounds).toBe(1);
    expect(interactiveHotDogPilotHits).toHaveLength(0);
    expect(interactiveHotDog.currentState.units['player-1'].pilotWounds).toBe(
      0,
    );

    expect(runnerBasePilotHits).toHaveLength(1);
    expect(runnerBasePilotHits[0].payload as IPilotHitPayload).toMatchObject({
      unitId: 'player-1',
      wounds: 1,
      totalWounds: 1,
      source: 'heat',
    });
    expect(runnerBase.units['player-1'].pilotWounds).toBe(1);
    expect(runnerHotDogPilotHits).toHaveLength(0);
    expect(runnerHotDog.units['player-1'].pilotWounds).toBe(0);
  });

  it('routes optional MaxTech heat critical damage in both heat resolvers', () => {
    const interactive = resolveHeatPhase(
      withInteractiveUnit(createInteractiveHeatSession(), 'player-1', {
        heat: 46,
      }),
      createScriptedDiceRoller([
        [6, 6],
        [3, 3],
        [1, 1],
      ]),
      {
        maxTechHeatScale: true,
        maxTechCriticalLocationRoller: () => 2,
      },
    );

    const runnerEvents: IGameEvent[] = [];
    const runnerD6 = [6, 6, 3, 3, 1].map((roll) => (roll - 1) / 6 + 0.001);
    const runnerManifests = new Map<string, CriticalSlotManifest>();
    const runnerState = runHeatPhase({
      state: createRunnerHeatState(
        createRunnerUnit({
          heat: 36,
          heatSinks: 0,
        }),
      ),
      events: runnerEvents,
      gameId: 'heat-environment-parity-test',
      random: {
        next: () => runnerD6.shift() ?? 0,
        nextInt: () => 2,
      } as unknown as SeededRandom,
      maxTechHeatScale: true,
      manifestsByUnit: runnerManifests,
    });

    const interactiveCritical = interactive.events.find(
      (event) =>
        event.type === GameEventType.CriticalHitResolved &&
        event.phase === GamePhase.Heat,
    );
    const runnerCritical = runnerEvents.find(
      (event) =>
        event.type === GameEventType.CriticalHitResolved &&
        event.phase === GamePhase.Heat,
    );

    expect(interactiveCritical).toMatchObject({
      payload: expect.objectContaining({
        unitId: 'player-1',
        location: 'right_torso',
        componentType: 'engine',
      }),
    });
    expect(runnerCritical).toMatchObject({
      payload: expect.objectContaining({
        unitId: 'player-1',
        location: 'right_torso',
        componentType: 'engine',
      }),
    });
    expect(
      interactive.currentState.units['player-1'].componentDamage?.engineHits,
    ).toBe(1);
    expect(runnerState.units['player-1'].componentDamage?.engineHits).toBe(1);
    expect(
      runnerEvents.find((event) => event.type === GameEventType.CriticalHit),
    ).toMatchObject({
      phase: GamePhase.Heat,
      payload: expect.objectContaining({
        unitId: 'player-1',
        location: 'right_torso',
        component: 'engine',
        count: 1,
      }),
    });
    expect(
      runnerEvents.find(
        (event) => event.type === GameEventType.ComponentDestroyed,
      ),
    ).toMatchObject({
      phase: GamePhase.Heat,
      payload: expect.objectContaining({
        unitId: 'player-1',
        location: 'right_torso',
        componentType: 'engine',
      }),
    });
    expect(runnerManifests.get('player-1')?.right_torso?.[0]?.destroyed).toBe(
      true,
    );
  });
});
