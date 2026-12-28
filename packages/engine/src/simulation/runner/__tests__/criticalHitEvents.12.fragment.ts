import type { CriticalHitEvent } from '@/utils/gameplay/criticalHitResolution/types';

import {
  GameEventType,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState/gameStateReducer';

import { emitCritEvents } from '../phases/weaponAttackHelpers';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import { buildPrimedRunnerScenario } from './criticalHitEvents.test-helpers';

it('replay preserves shield equipment from non-destroying shield critical events', () => {
  const scenario = buildPrimedRunnerScenario();
  const state = scenario.state;
  const criticalEvents: CriticalHitEvent[] = [
    {
      type: 'critical_hit_resolved',
      payload: {
        unitId: 'opponent-1',
        location: 'left_arm',
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'Medium Shield',
        effect: 'Equipment hit: Medium Shield',
        destroyed: false,
      },
    },
  ];
  const events: IGameEvent[] = [];

  emitCritEvents({
    events,
    gameId: state.gameId,
    turn: state.turn,
    attackerId: 'player-1',
    targetId: 'opponent-1',
    critEvents: criticalEvents,
    targetAlreadyDestroyed: false,
  });

  const replayed = events.reduce(applyEvent, state);

  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.CriticalHitResolved,
      payload: expect.objectContaining({
        componentName: 'Medium Shield',
        destroyed: false,
      }),
    }),
  );
  expect(events).not.toContainEqual(
    expect.objectContaining({
      type: GameEventType.ComponentDestroyed,
      payload: expect.objectContaining({
        componentName: 'Medium Shield',
      }),
    }),
  );
  expect(replayed.units['opponent-1'].destroyedEquipment).not.toContain(
    'Medium Shield',
  );
  expect(replayed.units['opponent-1'].componentDamage).toEqual(
    state.units['opponent-1'].componentDamage,
  );
});

it('replay preserves non-explosive Blue Shield shield-hit critical events without destroyed-equipment side effects', () => {
  const scenario = buildPrimedRunnerScenario();
  const state = scenario.state;
  const criticalEvents: CriticalHitEvent[] = [
    {
      type: 'critical_hit_resolved',
      payload: {
        unitId: 'opponent-1',
        location: 'left_arm',
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'Blue Shield Particle Field Damper',
        effect: 'Equipment hit: Blue Shield Particle Field Damper',
        destroyed: false,
      },
    },
  ];
  const events: IGameEvent[] = [];

  emitCritEvents({
    events,
    gameId: state.gameId,
    turn: state.turn,
    attackerId: 'player-1',
    targetId: 'opponent-1',
    critEvents: criticalEvents,
    targetAlreadyDestroyed: false,
  });

  const replayed = events.reduce(applyEvent, state);

  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.CriticalHitResolved,
      payload: expect.objectContaining({
        componentName: 'Blue Shield Particle Field Damper',
        destroyed: false,
      }),
    }),
  );
  expect(events).not.toContainEqual(
    expect.objectContaining({
      type: GameEventType.ComponentDestroyed,
      payload: expect.objectContaining({
        componentName: 'Blue Shield Particle Field Damper',
      }),
    }),
  );
  expect(replayed.units['opponent-1'].destroyedEquipment).not.toContain(
    'Blue Shield Particle Field Damper',
  );
  expect(replayed.units['opponent-1'].componentDamage).toEqual(
    state.units['opponent-1'].componentDamage,
  );
});

it('replay counts non-destroying Super-Cooled Myomer critical events without disabling equipment', () => {
  const scenario = buildPrimedRunnerScenario();
  const state = scenario.state;
  const criticalEvents: CriticalHitEvent[] = [
    {
      type: 'critical_hit_resolved',
      payload: {
        unitId: 'opponent-1',
        location: 'right_torso',
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'Super-Cooled Myomer',
        effect: 'Equipment hit: Super-Cooled Myomer',
        destroyed: false,
      },
    },
  ];
  const events: IGameEvent[] = [];

  emitCritEvents({
    events,
    gameId: state.gameId,
    turn: state.turn,
    attackerId: 'player-1',
    targetId: 'opponent-1',
    critEvents: criticalEvents,
    targetAlreadyDestroyed: false,
  });

  const replayed = events.reduce(applyEvent, state);

  expect(events).not.toContainEqual(
    expect.objectContaining({
      type: GameEventType.ComponentDestroyed,
      payload: expect.objectContaining({
        componentName: 'Super-Cooled Myomer',
      }),
    }),
  );
  expect(replayed.units['opponent-1'].componentDamage).toEqual({
    ...(state.units['opponent-1'].componentDamage ?? DEFAULT_COMPONENT_DAMAGE),
    superCooledMyomerHits: 1,
  });
  expect(replayed.units['opponent-1'].destroyedEquipment).not.toContain(
    'Super-Cooled Myomer',
  );
});

it('replay disables Super-Cooled Myomer on the sixth SCM critical event', () => {
  const scenario = buildPrimedRunnerScenario();
  const target = scenario.state.units['opponent-1'];
  const state: IGameState = {
    ...scenario.state,
    units: {
      ...scenario.state.units,
      'opponent-1': {
        ...target,
        componentDamage: {
          ...(target.componentDamage ?? DEFAULT_COMPONENT_DAMAGE),
          superCooledMyomerHits: 5,
        },
      },
    },
  };
  const criticalEvents: CriticalHitEvent[] = [
    {
      type: 'critical_hit_resolved',
      payload: {
        unitId: 'opponent-1',
        location: 'right_torso',
        slotIndex: 5,
        componentType: 'equipment',
        componentName: 'SCM',
        effect: 'Equipment destroyed: SCM',
        destroyed: true,
      },
    },
  ];
  const events: IGameEvent[] = [];

  emitCritEvents({
    events,
    gameId: state.gameId,
    turn: state.turn,
    attackerId: 'player-1',
    targetId: 'opponent-1',
    critEvents: criticalEvents,
    targetAlreadyDestroyed: false,
  });

  const replayed = events.reduce(applyEvent, state);

  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.ComponentDestroyed,
      payload: expect.objectContaining({
        unitId: 'opponent-1',
        componentType: 'equipment',
        componentName: 'SCM',
      }),
    }),
  );
  expect(replayed.units['opponent-1'].componentDamage).toEqual({
    ...(state.units['opponent-1'].componentDamage ?? DEFAULT_COMPONENT_DAMAGE),
    superCooledMyomerHits: 6,
  });
  expect(replayed.units['opponent-1'].destroyedEquipment).toContain('SCM');
});
