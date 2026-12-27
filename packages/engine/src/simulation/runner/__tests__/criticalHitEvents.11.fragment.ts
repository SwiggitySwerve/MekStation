import type { CriticalHitEvent } from '@/utils/gameplay/criticalHitResolution/types';

import {
  GameEventType,
  type ICriticalHitResolvedPayload,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState/gameStateReducer';

import { emitCritEvents } from '../phases/weaponAttackHelpers';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import { buildPrimedRunnerScenario } from './criticalHitEvents.test-helpers';

it('replay records generic equipment destruction from EquipmentDestroyed critical events', () => {
  const scenario = buildPrimedRunnerScenario();
  const target = scenario.state.units['opponent-1'];
  const state: IGameState = {
    ...scenario.state,
    units: {
      ...scenario.state.units,
      'opponent-1': {
        ...target,
        leftArmHasClaw: true,
        rightLegHasTalons: true,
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
        componentType: 'equipment',
        componentName: 'CASE',
        effect: 'Equipment destroyed: CASE',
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
        location: 'right_torso',
        componentType: 'equipment',
        componentName: 'CASE',
      }),
    }),
  );
  expect(replayed.units['opponent-1'].destroyedEquipment).toContain('CASE');
  expect(
    events.reduce(applyEvent, replayed).units['opponent-1'].destroyedEquipment,
  ).toEqual(['CASE']);
  expect(replayed.units['opponent-1'].componentDamage).toEqual(
    state.units['opponent-1'].componentDamage,
  );
  expect(replayed.units['opponent-1'].leftArmHasClaw).toBe(true);
  expect(replayed.units['opponent-1'].rightLegHasTalons).toBe(true);
});

it('replay records represented RISC Laser Pulse Module linked-laser criticals without generic equipment destruction', () => {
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
        componentName: 'RISC Laser Pulse Module',
        linkedCriticalWeaponId: 'medium-laser-0',
        linkedCriticalWeaponName: 'Medium Laser',
        effect: 'Weapon destroyed: Medium Laser',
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

  expect(
    replayed.units['opponent-1'].componentDamage?.weaponsDestroyed,
  ).toContain('medium-laser-0');
  expect(replayed.units['opponent-1'].destroyedEquipment).not.toContain(
    'RISC Laser Pulse Module',
  );
});

it('replay records inoperable-linked RISC Laser Pulse Module criticals as generic module destruction', () => {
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
          weaponsDestroyed: ['medium-laser-0'],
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
        componentType: 'equipment',
        componentName: 'RISC Laser Pulse Module',
        effect: 'Equipment destroyed: RISC Laser Pulse Module',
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

  expect(
    replayed.units['opponent-1'].componentDamage?.weaponsDestroyed,
  ).toEqual(['medium-laser-0']);
  expect(replayed.units['opponent-1'].destroyedEquipment).toEqual([
    'RISC Laser Pulse Module',
  ]);
});

it('replay records HarJel critical breach state while preserving destroyed-equipment idempotency', () => {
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
        componentName: 'HarJel',
        effect: 'Equipment destroyed: HarJel',
        destroyed: true,
        breached: true,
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

  const resolvedPayload = events.find(
    (event) => event.type === GameEventType.CriticalHitResolved,
  )?.payload as ICriticalHitResolvedPayload | undefined;
  expect(resolvedPayload).toEqual(
    expect.objectContaining({
      componentName: 'HarJel',
      destroyed: true,
      breached: true,
    }),
  );

  const replayed = events.reduce(applyEvent, state);
  const replayedTarget = replayed.units['opponent-1'];
  expect(replayedTarget).toBeDefined();
  expect(replayedTarget?.componentDamage).toBeDefined();
  expect(replayedTarget?.destroyedEquipment).toContain('HarJel');
  expect(replayedTarget?.componentDamage?.breachedLocations).toEqual([
    'right_torso',
  ]);

  const replayedTwiceTarget = events.reduce(applyEvent, replayed).units[
    'opponent-1'
  ];
  expect(replayedTwiceTarget).toBeDefined();
  expect(replayedTwiceTarget?.componentDamage).toBeDefined();
  expect(replayedTwiceTarget?.destroyedEquipment).toEqual(['HarJel']);
  expect(replayedTwiceTarget?.componentDamage?.breachedLocations).toEqual([
    'right_torso',
  ]);
});
