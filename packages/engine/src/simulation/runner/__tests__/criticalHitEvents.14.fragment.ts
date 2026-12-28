import type { CriticalHitEvent } from '@/utils/gameplay/criticalHitResolution/types';

import { type IGameEvent, type IGameState } from '@/types/gameplay';
import {
  electronicWarfareFromUnits,
  isStealthArmorActive,
} from '@/utils/gameplay/electronicWarfare';
import { applyEvent } from '@/utils/gameplay/gameState/gameStateReducer';

import { emitCritEvents } from '../phases/weaponAttackHelpers';
import { buildPrimedRunnerScenario } from './criticalHitEvents.test-helpers';

it('replay deactivates same-unit ECM suites from represented ECM equipment critical events', () => {
  const scenario = buildPrimedRunnerScenario();
  const state: IGameState = {
    ...scenario.state,
    units: {
      ...scenario.state.units,
      'opponent-1': {
        ...scenario.state.units['opponent-1'],
        ecmSuites: [
          {
            type: 'guardian' as const,
            sourceEquipmentId: 'ISGuardianECMSuite',
          },
          { type: 'angel' as const, sourceEquipmentId: 'ISAngelECMSuite' },
        ],
      },
      'player-1': {
        ...scenario.state.units['player-1'],
        ecmSuites: [
          {
            type: 'guardian' as const,
            sourceEquipmentId: 'ISGuardianECMSuite',
          },
        ],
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
        componentName: 'Guardian ECM Suite',
        effect: 'Equipment destroyed: Guardian ECM Suite',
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

  expect(replayed.units['opponent-1'].destroyedEquipment).toContain(
    'Guardian ECM Suite',
  );
  expect(
    electronicWarfareFromUnits(replayed.units)
      .ecmSuites.map((suite) => suite.entityId)
      .sort(),
  ).toEqual(['opponent-1:ISAngelECMSuite:1', 'player-1:ISGuardianECMSuite:0']);
});

it('replay removes own operational ECM state required by BattleMech stealth armor', () => {
  const scenario = buildPrimedRunnerScenario();
  const target = scenario.state.units['opponent-1'];
  const state: IGameState = {
    ...scenario.state,
    units: {
      ...scenario.state.units,
      'opponent-1': {
        ...target,
        hasStealthArmor: true,
        ecmSuites: [
          {
            type: 'guardian' as const,
            sourceEquipmentId: 'ISGuardianECMSuite',
          },
        ],
      },
      'player-1': {
        ...scenario.state.units['player-1'],
        ecmSuites: [
          {
            type: 'guardian' as const,
            sourceEquipmentId: 'ISGuardianECMSuite',
          },
        ],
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
        componentName: 'Guardian ECM Suite',
        effect: 'Equipment destroyed: Guardian ECM Suite',
        destroyed: true,
      },
    },
  ];
  const events: IGameEvent[] = [];

  expect(isStealthArmorActive(state.units['opponent-1'])).toBe(true);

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

  expect(replayed.units['opponent-1'].hasStealthArmor).toBe(true);
  expect(isStealthArmorActive(replayed.units['opponent-1'])).toBe(false);
  expect(
    electronicWarfareFromUnits(replayed.units).ecmSuites.map(
      (suite) => suite.entityId,
    ),
  ).toEqual(['player-1:ISGuardianECMSuite:0']);
});
