import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  FiringArc,
  GameEventType,
  type ICriticalHitResolvedPayload,
  type IGameEvent,
  type IGameState,
  type IPSRTriggeredPayload,
  PSRTrigger,
} from '@/types/gameplay';
import {
  buildCriticalSlotManifest,
  buildDefaultCriticalSlotManifest,
} from '@/utils/gameplay/criticalHitResolution';
import { applyEvent } from '@/utils/gameplay/gameState/gameStateReducer';

import { resolveWeaponHit } from '../phases/weaponAttackHitResolution';
import {
  buildPrimedRunnerScenario,
  createCritProbeWeapon,
  scriptedRoller,
} from './criticalHitEvents.test-helpers';

it('runner queues no piloting roll when leg structure takes damage', () => {
  const scenario = buildPrimedRunnerScenario();
  const events: IGameEvent[] = [];

  const next = resolveWeaponHit({
    currentState: scenario.state,
    events,
    gameId: scenario.state.gameId,
    unitId: 'player-1',
    targetId: 'opponent-1',
    weaponId: 'leg-probe',
    weapon: createCritProbeWeapon('leg-probe'),
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    // hit location 4+5 = left leg, crit trigger 1+1 = no crit.
    d6Roller: scriptedRoller([4, 5, 1, 1]),
    getOrSeedManifest: () => buildDefaultCriticalSlotManifest(),
  });

  expect(next.units['opponent-1'].structure.left_leg).toBeLessThan(
    scenario.state.units['opponent-1'].structure.left_leg,
  );
  expect(
    events.filter((event) => event.type === GameEventType.PSRTriggered),
  ).toEqual([]);
  expect(next.units['opponent-1'].pendingPSRs ?? []).toEqual([]);
});

it('runner queues no piloting roll when an engine crit resolves', () => {
  const scenario = buildPrimedRunnerScenario();
  const events: IGameEvent[] = [];
  const getOrSeedManifest = (unitId: string): CriticalSlotManifest => {
    const existing = scenario.manifestsByUnit.get(unitId);
    if (existing) return existing;
    const seeded = buildDefaultCriticalSlotManifest();
    scenario.manifestsByUnit.set(unitId, seeded);
    return seeded;
  };

  const next = resolveWeaponHit({
    currentState: scenario.state,
    events,
    gameId: scenario.state.gameId,
    unitId: 'player-1',
    targetId: 'opponent-1',
    weaponId: 'engine-probe',
    weapon: createCritProbeWeapon(),
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    // hit location 3+4 = CT, crit trigger 4+4 = one crit,
    // slot-selection 1 = first CT slot (engine).
    d6Roller: scriptedRoller([3, 4, 4, 4, 1]),
    getOrSeedManifest,
    manifestsByUnit: scenario.manifestsByUnit,
  });

  const engineResolved = events.find(
    (event) =>
      event.type === GameEventType.CriticalHitResolved &&
      (event.payload as ICriticalHitResolvedPayload).componentType === 'engine',
  );
  expect(engineResolved).toBeDefined();

  expect(events.map(({ type }) => type)).not.toContain(
    GameEventType.PSRTriggered,
  );
  expect(next.units['opponent-1'].pendingPSRs ?? []).toEqual([]);
});

it('runner removes claw punch modifiers when a claw equipment critical resolves', () => {
  const scenario = buildPrimedRunnerScenario();
  const events: IGameEvent[] = [];
  const target = scenario.state.units['opponent-1'];
  const state: IGameState = {
    ...scenario.state,
    units: {
      ...scenario.state.units,
      'opponent-1': {
        ...target,
        leftArmHasClaw: true,
        rightArmHasClaw: true,
      },
    },
  };
  const manifest = buildCriticalSlotManifest({
    right_arm: [
      {
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'Claw',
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
    weaponId: 'claw-crit-probe',
    weapon: createCritProbeWeapon('claw-crit-probe'),
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    // hit location 1+2 = right arm, crit trigger 4+4 = one crit,
    // slot-selection 1 = the claw equipment slot.
    d6Roller: scriptedRoller([1, 2, 4, 4, 1]),
    getOrSeedManifest: () => manifest,
  });

  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.CriticalHitResolved,
      payload: expect.objectContaining({
        unitId: 'opponent-1',
        location: 'right_arm',
        componentType: 'equipment',
        componentName: 'Claw',
        destroyed: true,
      }),
    }),
  );
  expect(events).toContainEqual(
    expect.objectContaining({
      type: GameEventType.ComponentDestroyed,
      payload: expect.objectContaining({
        unitId: 'opponent-1',
        location: 'right_arm',
        componentType: 'equipment',
        componentName: 'Claw',
      }),
    }),
  );
  expect(next.units['opponent-1'].leftArmHasClaw).toBe(true);
  expect(next.units['opponent-1'].rightArmHasClaw).toBe(false);

  const replayed = events.reduce(applyEvent, state);
  expect(replayed.units['opponent-1'].leftArmHasClaw).toBe(true);
  expect(replayed.units['opponent-1'].rightArmHasClaw).toBe(false);
  expect(replayed.units['opponent-1'].destroyedEquipment).toEqual(['Claw']);
});
