import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type IPilotHitPayload,
} from '@/types/gameplay';

import { SeededRandom } from '../../core/SeededRandom';
import { runHeatPhase } from '../phases/postCombat';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import {
  createScriptedHeatRandom,
  createUnit,
  makeMinimalState,
} from './heatEvents.test-helpers';

describe('runHeatPhase (Phase 4 — Heat Lifecycle Events)', () => {
  it('emits heat-sourced PilotHit and mutates wounds when life support is damaged', () => {
    const unit = createUnit(
      'player-1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        heat: 25,
        heatSinks: 0,
        componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, lifeSupport: 1 },
      },
    );
    const state = makeMinimalState({ 'player-1': unit });
    const events: IGameEvent[] = [];
    const random = new SeededRandom(42);

    const newState = runHeatPhase({
      state,
      events,
      gameId: state.gameId,
      random,
    });

    const pilotHit = events.find((e) => e.type === GameEventType.PilotHit);
    expect(pilotHit).toBeDefined();
    expect(pilotHit!.payload as IPilotHitPayload).toMatchObject({
      unitId: 'player-1',
      wounds: 2,
      totalWounds: 2,
      source: 'heat',
      consciousnessCheckRequired: true,
      consciousnessCheckPassed: true,
    });
    expect(newState.units['player-1']).toMatchObject({
      pilotWounds: 2,
      pilotConscious: true,
      destroyed: false,
    });
  });

  it('applies Hot Dog relief to optional MaxTech heat critical damage rolls', () => {
    const unit = createUnit(
      'player-1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        heat: 36,
        heatSinks: 0,
        abilities: ['artificial_pain_shunt', 'hot-dog'],
      },
    );
    const events: IGameEvent[] = [];

    const newState = runHeatPhase({
      state: makeMinimalState({ 'player-1': unit }),
      events,
      gameId: 'maxtech-heat-critical-hot-dog-test',
      random: createScriptedHeatRandom([3, 4], 2),
      maxTechHeatScale: true,
    });

    expect(
      events.some((event) => event.type === GameEventType.CriticalHitResolved),
    ).toBe(false);
    expect(newState.units['player-1'].componentDamage?.engineHits ?? 0).toBe(0);
  });

  it('applies consciousness SPAs to heat-sourced pilot damage', () => {
    const unit = createUnit(
      'player-1',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        abilities: ['pain-resistance'],
        heat: 15,
        heatSinks: 0,
        componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, lifeSupport: 1 },
      },
    );
    const state = makeMinimalState({ 'player-1': unit });
    const events: IGameEvent[] = [];

    const newState = runHeatPhase({
      state,
      events,
      gameId: state.gameId,
      random: { next: () => 0.2 } as SeededRandom,
    });

    const pilotHit = events.find((e) => e.type === GameEventType.PilotHit);
    expect(pilotHit?.payload as IPilotHitPayload).toMatchObject({
      unitId: 'player-1',
      wounds: 1,
      totalWounds: 1,
      source: 'heat',
      consciousnessCheckRequired: true,
      consciousnessCheckPassed: true,
    });
    expect(newState.units['player-1']).toMatchObject({
      pilotWounds: 1,
      pilotConscious: true,
      destroyed: false,
    });
  });
});
