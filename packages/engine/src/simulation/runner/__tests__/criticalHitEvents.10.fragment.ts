import {
  FiringArc,
  GameEventType,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { buildCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import { applyEvent } from '@/utils/gameplay/gameState/gameStateReducer';

import { resolveWeaponHit } from '../phases/weaponAttackHitResolution';
import {
  buildPrimedRunnerScenario,
  createCritProbeWeapon,
  scriptedRoller,
} from './criticalHitEvents.test-helpers';

it('runner removes talon kick modifiers when a talons equipment critical resolves', () => {
  const scenario = buildPrimedRunnerScenario();
  const events: IGameEvent[] = [];
  const target = scenario.state.units['opponent-1'];
  const state: IGameState = {
    ...scenario.state,
    units: {
      ...scenario.state.units,
      'opponent-1': {
        ...target,
        leftLegHasTalons: true,
        rightLegHasTalons: true,
      },
    },
  };
  const manifest = buildCriticalSlotManifest({
    right_leg: [
      {
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'Talons',
        destroyed: false,
      },
    ],
  });

  const next = resolveWeaponHit({
    currentState: state,
    events,
    gameId: state.gameId,
    unitId: 'player-1',
    targetId: 'opponent-1',
    weaponId: 'talons-crit-probe',
    weapon: createCritProbeWeapon('talons-crit-probe'),
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    // hit location 2+3 = right leg, crit trigger 4+4 = one crit,
    // slot-selection 1 = the talons equipment slot.
    d6Roller: scriptedRoller([2, 3, 4, 4, 1]),
    getOrSeedManifest: () => manifest,
  });

  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.CriticalHitResolved,
      payload: expect.objectContaining({
        unitId: 'opponent-1',
        location: 'right_leg',
        componentType: 'equipment',
        componentName: 'Talons',
        destroyed: true,
      }),
    }),
  );
  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.ComponentDestroyed,
      payload: expect.objectContaining({
        unitId: 'opponent-1',
        location: 'right_leg',
        componentType: 'equipment',
        componentName: 'Talons',
      }),
    }),
  );
  expect(next.units['opponent-1'].leftLegHasTalons).toBe(true);
  expect(next.units['opponent-1'].rightLegHasTalons).toBe(false);

  const replayed = events.reduce(applyEvent, state);
  expect(replayed.units['opponent-1'].leftLegHasTalons).toBe(true);
  expect(replayed.units['opponent-1'].rightLegHasTalons).toBe(false);
  expect(replayed.units['opponent-1'].destroyedEquipment).toEqual(['Talons']);
});

it('runner reduces Partial Wing jump bonus when a partial-wing equipment critical resolves', () => {
  const scenario = buildPrimedRunnerScenario();
  const events: IGameEvent[] = [];
  const target = scenario.state.units['opponent-1'];
  const state: IGameState = {
    ...scenario.state,
    units: {
      ...scenario.state.units,
      'opponent-1': {
        ...target,
        partialWingJumpBonus: 2,
      },
    },
  };
  const manifest = buildCriticalSlotManifest({
    right_torso: [
      {
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'Partial Wing',
        destroyed: false,
      },
    ],
  });

  const next = resolveWeaponHit({
    currentState: state,
    events,
    gameId: state.gameId,
    unitId: 'player-1',
    targetId: 'opponent-1',
    weaponId: 'partial-wing-crit-probe',
    weapon: createCritProbeWeapon('partial-wing-crit-probe'),
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    // hit location 3+3 = right torso, crit trigger 4+4 = one crit,
    // slot-selection 1 = the Partial Wing equipment slot.
    d6Roller: scriptedRoller([3, 3, 4, 4, 1]),
    getOrSeedManifest: () => manifest,
  });

  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.CriticalHitResolved,
      payload: expect.objectContaining({
        unitId: 'opponent-1',
        location: 'right_torso',
        componentType: 'equipment',
        componentName: 'Partial Wing',
        destroyed: true,
      }),
    }),
  );
  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.ComponentDestroyed,
      payload: expect.objectContaining({
        unitId: 'opponent-1',
        location: 'right_torso',
        componentType: 'equipment',
        componentName: 'Partial Wing',
      }),
    }),
  );
  expect(next.units['opponent-1'].partialWingJumpBonus).toBe(1);

  const replayed = events.reduce(applyEvent, state);
  expect(replayed.units['opponent-1'].partialWingJumpBonus).toBe(1);
  expect(replayed.units['opponent-1'].destroyedEquipment).toEqual([
    'Partial Wing',
  ]);
});
