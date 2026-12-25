import {
  GameEventType,
  type IGameEvent,
  type IPSRResolvedPayload,
  PSRTrigger,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit';
import {
  createEnteringWaterPSR,
  createDamagePSR,
  createRubblePSR,
  createSkiddingPSR,
  createSwampBogDownPSR,
} from '@/utils/gameplay/pilotingSkillRolls';

import { runPSRPhase } from '../phases/postCombat';
import {
  fixedRandom,
  makeUnit,
  makeState,
} from './psrPhase.behavior.test-helpers';

describe('runPSRPhase behavior', () => {
  it('applies Maneuvering Ace to source-backed skidding PSR target numbers', () => {
    const unit = makeUnit({
      abilities: ['maneuvering-ace'],
      pendingPSRs: [createSkiddingPSR('player-1', undefined, 1)],
    });
    const state = makeState(unit);
    const events: IGameEvent[] = [];

    runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: fixedRandom(0.5),
    });

    const resolved = events.find((e) => e.type === GameEventType.PSRResolved)
      ?.payload as IPSRResolvedPayload | undefined;
    expect(resolved).toMatchObject({
      unitId: 'player-1',
      targetNumber: 5,
      modifiers: 0,
      passed: true,
      reasonCode: PSRTrigger.Skidding,
    });
  });

  it('applies Maneuvering Ace to represented out-of-control PSR target numbers', () => {
    const unit = makeUnit({
      abilities: ['maneuvering-ace'],
      pendingPSRs: [
        {
          ...createDamagePSR('player-1'),
          additionalModifier: 0,
          reasonCode: PSRTrigger.OutOfControl,
          triggerSource: PSRTrigger.OutOfControl,
        },
      ],
    });
    const state = makeState(unit);
    const events: IGameEvent[] = [];

    runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: fixedRandom(0.5),
    });

    const resolved = events.find((e) => e.type === GameEventType.PSRResolved)
      ?.payload as IPSRResolvedPayload | undefined;
    expect(resolved).toMatchObject({
      unitId: 'player-1',
      targetNumber: 4,
      modifiers: -1,
      passed: true,
      reasonCode: PSRTrigger.OutOfControl,
    });
  });

  it('applies Animal Mimicry to quad BattleMech PSR target numbers', () => {
    const unit = makeUnit({
      abilities: ['animal_mimic'],
      isQuad: true,
      pendingPSRs: [createDamagePSR('player-1')],
    });
    const state = makeState(unit);
    const events: IGameEvent[] = [];

    runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: fixedRandom(0.5),
    });

    const resolved = events.find((e) => e.type === GameEventType.PSRResolved)
      ?.payload as IPSRResolvedPayload | undefined;
    expect(resolved).toMatchObject({
      unitId: 'player-1',
      // -1, and -2 for four whole legs (QuadMek.java:323-372).
      targetNumber: 3,
      modifiers: -2,
      passed: true,
      reasonCode: PSRTrigger.PhaseDamage20Plus,
    });
  });

  it('applies Frogman to source-backed depth-2 entering-water PSRs', () => {
    const unit = makeUnit({
      abilities: ['tm_frogman'],
      unitType: UnitType.BATTLEMECH,
      pendingPSRs: [
        createEnteringWaterPSR('player-1', undefined, { waterDepth: 2 }),
      ],
    });
    const state = makeState(unit);
    const events: IGameEvent[] = [];

    runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: fixedRandom(0.5),
    });

    const resolved = events.find((e) => e.type === GameEventType.PSRResolved)
      ?.payload as IPSRResolvedPayload | undefined;
    expect(resolved).toMatchObject({
      unitId: 'player-1',
      targetNumber: 4,
      modifiers: -1,
      passed: true,
      reasonCode: PSRTrigger.EnteringWater,
    });
  });

  it('applies Mountaineer to source-backed entering-rubble PSRs', () => {
    const unit = makeUnit({
      abilities: ['tm_mountaineer'],
      pendingPSRs: [createRubblePSR('player-1')],
    });
    const state = makeState(unit);
    const events: IGameEvent[] = [];

    runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: fixedRandom(0.5),
    });

    const resolved = events.find((e) => e.type === GameEventType.PSRResolved)
      ?.payload as IPSRResolvedPayload | undefined;
    expect(resolved).toMatchObject({
      unitId: 'player-1',
      targetNumber: 4,
      modifiers: -1,
      passed: true,
      reasonCode: PSRTrigger.EnteringRubble,
    });
  });

  it('applies Swamp Beast to source-backed swamp bog-down PSRs', () => {
    const unit = makeUnit({
      abilities: ['tm_swamp_beast'],
      unitType: UnitType.BATTLEMECH,
      pendingPSRs: [createSwampBogDownPSR('player-1')],
    });
    const state = makeState(unit);
    const events: IGameEvent[] = [];

    runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: fixedRandom(0.5),
    });

    const resolved = events.find((e) => e.type === GameEventType.PSRResolved)
      ?.payload as IPSRResolvedPayload | undefined;
    expect(resolved).toMatchObject({
      unitId: 'player-1',
      targetNumber: 4,
      modifiers: -1,
      passed: true,
      reasonCode: PSRTrigger.SwampBogDown,
    });
  });

  it('marks failed swamp bog-down PSRs stuck without fall or pilot damage', () => {
    const unit = makeUnit({
      pendingPSRs: [createSwampBogDownPSR('player-1')],
    });
    const state = makeState(unit);
    const events: IGameEvent[] = [];

    const next = runPSRPhase({
      state,
      events,
      gameId: state.gameId,
      random: fixedRandom(0),
    });

    expect(next.units['player-1']).toMatchObject({
      isStuck: true,
      prone: false,
      pilotWounds: 0,
      pendingPSRs: [],
    });
    expect(events.map((event) => event.type)).toContain(
      GameEventType.UnitStuck,
    );
    expect(events.some((event) => event.type === GameEventType.UnitFell)).toBe(
      false,
    );
    expect(events.some((event) => event.type === GameEventType.PilotHit)).toBe(
      false,
    );
  });
});
