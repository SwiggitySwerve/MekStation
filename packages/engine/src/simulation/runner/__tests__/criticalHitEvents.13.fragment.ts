import type { CriticalHitEvent } from '@/utils/gameplay/criticalHitResolution/types';

import {
  GameEventType,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState/gameStateReducer';

import { emitCritEvents } from '../phases/weaponAttackHelpers';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import {
  buildPrimedRunnerScenario,
  playtest3AutocannonCriticalEventCases,
} from './criticalHitEvents.test-helpers';

it('replay marks Emergency Coolant System state damaged from equipment critical events', () => {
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
        componentName: 'Emergency Coolant System',
        effect: 'Equipment destroyed: Emergency Coolant System',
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
        componentName: 'Emergency Coolant System',
      }),
    }),
  );
  expect(replayed.units['opponent-1'].componentDamage).toEqual({
    ...(state.units['opponent-1'].componentDamage ?? DEFAULT_COMPONENT_DAMAGE),
    emergencyCoolantSystemDamaged: true,
  });
  expect(replayed.units['opponent-1'].destroyedEquipment).toContain(
    'Emergency Coolant System',
  );
});

it.each(playtest3AutocannonCriticalEventCases)(
  'replay records first PLAYTEST_3 $componentName critical without destroying the weapon',
  ({ componentName, weaponId }) => {
    const scenario = buildPrimedRunnerScenario();
    const state = scenario.state;
    const criticalEvents: CriticalHitEvent[] = [
      {
        type: 'critical_hit_resolved',
        payload: {
          unitId: 'opponent-1',
          location: 'right_torso',
          slotIndex: 0,
          componentType: 'weapon',
          componentName,
          weaponId,
          effect: `Equipment hit: ${componentName}`,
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
          componentName,
        }),
      }),
    );
    expect(replayed.units['opponent-1'].componentDamage).toEqual({
      ...(state.units['opponent-1'].componentDamage ??
        DEFAULT_COMPONENT_DAMAGE),
      playtestAutocannonFirstCrits: [weaponId],
    });
    expect(
      replayed.units['opponent-1'].componentDamage?.weaponsDestroyed,
    ).not.toContain(weaponId);
  },
);

it.each(playtest3AutocannonCriticalEventCases)(
  'replay destroys a PLAYTEST_3 $componentName after first-hit state exists',
  ({ componentName, weaponId }) => {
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
            playtestAutocannonFirstCrits: [weaponId],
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
          slotIndex: 0,
          componentType: 'weapon',
          componentName,
          weaponId,
          effect: `Weapon destroyed: ${componentName}`,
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
          componentType: 'weapon',
          componentName,
        }),
      }),
    );
    expect(replayed.units['opponent-1'].componentDamage).toEqual({
      ...(state.units['opponent-1'].componentDamage ??
        DEFAULT_COMPONENT_DAMAGE),
      weaponsDestroyed: [weaponId],
    });
  },
);
