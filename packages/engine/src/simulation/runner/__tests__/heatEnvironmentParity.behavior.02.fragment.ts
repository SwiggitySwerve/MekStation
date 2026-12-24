/**
 * Behavior-class coverage for heat environment parity boundaries.
 *
 * The event-session heat resolver accepts water/fire providers, and the
 * quick-sim runner heat phase consumes occupied grid terrain for water/fire
 * effects. These tests keep the remaining generic environment boundary explicit
 * so the validation catalog does not overstate runner parity.
 */

import {
  GameEventType,
  type IGameEvent,
  type IHeatPayload,
} from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { resolveHeatPhase } from '@/utils/gameplay/gameSession';

import { SeededRandom } from '../../core/SeededRandom';
import { runHeatPhase } from '../phases/postCombat';
import {
  fixedRoller,
  createPpc,
  createRunnerPpc,
  createInteractiveHeatSession,
  createRunnerUnit,
  createRunnerHeatState,
  withInteractiveUnit,
  heatPayloads,
} from './heatEnvironmentParity.behavior.test-helpers';

describe('heat environment runner/interactive parity boundaries', () => {
  it('applies weapon cooling quirks but does not consume local-only Cool Under Fire in heat resolution', () => {
    const interactive = resolveHeatPhase(
      withInteractiveUnit(
        createInteractiveHeatSession([createPpc('ppc-1')]),
        'player-1',
        {
          heat: 20,
          abilities: ['cool-under-fire'],
          weaponQuirks: { 'ppc-1': ['improved_cooling'] },
        },
      ),
      fixedRoller,
    );
    const interactiveDissipation = heatPayloads(
      interactive,
      GameEventType.HeatDissipated,
    )[0];

    const runnerEvents: IGameEvent[] = [];
    const runnerState = runHeatPhase({
      state: createRunnerHeatState(
        createRunnerUnit({
          heat: 20,
          abilities: ['cool-under-fire'],
          weaponQuirks: { 'ppc-1': ['improved_cooling'] },
          weaponsFiredThisTurn: ['ppc-1'],
        }),
      ),
      events: runnerEvents,
      gameId: 'heat-environment-parity-test',
      random: new SeededRandom(654),
      weaponsByUnit: new Map([['player-1', [createRunnerPpc('ppc-1')]]]),
    });
    const runnerDissipation = runnerEvents
      .filter((event) => event.type === GameEventType.HeatDissipated)
      .map((event) => event.payload as IHeatPayload)[0];

    expect(
      heatPayloads(interactive, GameEventType.HeatGenerated).filter(
        (payload) => payload.source === 'firing',
      ),
    ).toEqual([expect.objectContaining({ amount: 9 })]);
    expect(interactiveDissipation).toMatchObject({
      amount: -10,
      newTotal: 19,
      breakdown: {
        baseDissipation: 10,
        heatGenerationReduction: 0,
      },
    });
    expect(
      runnerEvents
        .filter((event) => event.type === GameEventType.HeatGenerated)
        .map((event) => event.payload as IHeatPayload),
    ).toEqual([expect.objectContaining({ amount: 9, source: 'firing' })]);
    expect(runnerDissipation).toMatchObject({
      amount: -10,
      newTotal: 19,
      breakdown: {
        baseDissipation: 10,
        heatGenerationReduction: 0,
      },
    });
    expect(runnerState.units['player-1'].heat).toBe(19);
  });

  it('applies atmosphere and temperature heat modifiers in the interactive resolver and quick-sim runHeatPhase', () => {
    const scenarios = [
      {
        conditions: createEnvironmentalConditions({
          atmosphere: 'thin',
          temperature: 'extreme_heat',
        }),
        expectedDissipation: 6,
        expectedHeat: 4,
        expectedModifier: -4,
      },
      {
        conditions: createEnvironmentalConditions({
          temperature: 'extreme_cold',
        }),
        expectedDissipation: 12,
        expectedHeat: 0,
        expectedModifier: 2,
      },
    ];

    for (const scenario of scenarios) {
      const interactive = resolveHeatPhase(
        withInteractiveUnit(createInteractiveHeatSession(), 'player-1', {
          heat: 10,
        }),
        fixedRoller,
        {
          environmentalConditions: scenario.conditions,
        },
      );
      const interactiveDissipation = heatPayloads(
        interactive,
        GameEventType.HeatDissipated,
      )[0];

      const runnerEvents: IGameEvent[] = [];
      const runnerState = runHeatPhase({
        state: createRunnerHeatState(createRunnerUnit({ heat: 10 })),
        events: runnerEvents,
        gameId: 'heat-environment-parity-test',
        random: new SeededRandom(654),
        environmentalConditions: scenario.conditions,
      });
      const runnerDissipation = runnerEvents
        .filter((event) => event.type === GameEventType.HeatDissipated)
        .map((event) => event.payload as IHeatPayload)[0];

      expect(interactiveDissipation).toMatchObject({
        amount: -scenario.expectedDissipation,
        newTotal: scenario.expectedHeat,
        breakdown: {
          baseDissipation: 10,
          waterBonus: 0,
          environmentalModifier: scenario.expectedModifier,
        },
      });
      expect(runnerDissipation).toMatchObject({
        amount: -scenario.expectedDissipation,
        newTotal: scenario.expectedHeat,
        breakdown: {
          baseDissipation: 10,
          waterBonus: 0,
          environmentalModifier: scenario.expectedModifier,
        },
      });
      expect(runnerState.units['player-1'].heat).toBe(scenario.expectedHeat);
    }
  });
});
