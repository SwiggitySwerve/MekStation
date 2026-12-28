import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  FiringArc,
  GameEventType,
  type IAmmoExplosionPayload,
  type IComponentDestroyedPayload,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { buildCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import type { IWeapon } from '../../ai/types';

import { resolveWeaponHit } from '../phases/weaponAttackHitResolution';
import {
  buildPrimedRunnerScenario,
  createAC20,
  createAmmoBin,
  createCritProbeWeapon,
  scriptedRoller,
} from './criticalHitEvents.test-helpers';

it('ammo criticals target the exact hydrated bin before same-location fallback', () => {
  const runAmmoCrit = (slotSelectionDice: readonly [number, number]) => {
    const emptyBin = createAmmoBin('right-torso-empty-bin', 0);
    const loadedBin = createAmmoBin('right-torso-loaded-bin', 5);
    const scenario = buildPrimedRunnerScenario();
    const target = scenario.state.units['opponent-1'];
    const state: IGameState = {
      ...scenario.state,
      units: {
        ...scenario.state.units,
        'opponent-1': {
          ...target,
          ammoState: {
            [emptyBin.binId]: emptyBin,
            [loadedBin.binId]: loadedBin,
          },
        },
      },
    };
    const manifest = buildCriticalSlotManifest({
      right_torso: [
        {
          slotIndex: 0,
          componentType: 'ammo',
          componentName: 'IS Ammo AC/20',
          ammoBinId: emptyBin.binId,
          destroyed: false,
        },
        {
          slotIndex: 1,
          componentType: 'ammo',
          componentName: 'IS Ammo AC/20',
          ammoBinId: loadedBin.binId,
          destroyed: false,
        },
      ],
    });
    const manifestsByUnit = new Map<string, CriticalSlotManifest>([
      ['opponent-1', manifest],
    ]);
    const events: IGameEvent[] = [];
    const next = resolveWeaponHit({
      currentState: state,
      events,
      gameId: state.gameId,
      unitId: 'player-1',
      targetId: 'opponent-1',
      weaponId: 'ammo-crit-probe',
      weapon: createCritProbeWeapon('ammo-crit-probe'),
      attackRoll: 12,
      toHitNumber: 2,
      firingArc: FiringArc.Front,
      partialCover: false,
      // Hit location 3+3 = right_torso, crit trigger 4+4 = one crit.
      d6Roller: scriptedRoller([3, 3, 4, 4, ...slotSelectionDice]),
      getOrSeedManifest: () => manifest,
      manifestsByUnit,
      weaponsByUnit: new Map<string, readonly IWeapon[]>([
        ['player-1', [createCritProbeWeapon('ammo-crit-probe')]],
        ['opponent-1', [createAC20()]],
      ]),
    });

    return { events, next, emptyBin, loadedBin };
  };

  const emptyTarget = runAmmoCrit([1, 1]);
  const emptyResolved = emptyTarget.events.find(
    (event) => event.type === GameEventType.CriticalHitResolved,
  ) as IGameEvent & { payload: ICriticalHitResolvedPayload };
  const emptyDestroyed = emptyTarget.events.find(
    (event) => event.type === GameEventType.ComponentDestroyed,
  ) as IGameEvent & { payload: IComponentDestroyedPayload };
  expect(emptyResolved.payload).toMatchObject({
    componentType: 'ammo',
    ammoBinId: emptyTarget.emptyBin.binId,
  });
  expect(emptyDestroyed.payload).toMatchObject({
    componentType: 'ammo',
    ammoBinId: emptyTarget.emptyBin.binId,
  });
  expect(
    emptyTarget.events.some(
      (event) => event.type === GameEventType.AmmoExplosion,
    ),
  ).toBe(false);
  expect(
    emptyTarget.next.units['opponent-1'].ammoState?.[
      emptyTarget.loadedBin.binId
    ].remainingRounds,
  ).toBe(5);

  const loadedTarget = runAmmoCrit([1, 2]);
  const explosion = loadedTarget.events.find(
    (event) => event.type === GameEventType.AmmoExplosion,
  ) as IGameEvent & { payload: IAmmoExplosionPayload };
  expect(explosion.payload).toMatchObject({
    binId: loadedTarget.loadedBin.binId,
    weaponType: 'ac-20',
    roundsDestroyed: 5,
    source: 'CritInduced',
  });
  expect(
    loadedTarget.next.units['opponent-1'].ammoState?.[
      loadedTarget.loadedBin.binId
    ].remainingRounds,
  ).toBe(0);
});

it('cascades represented charged PPC Capacitor critical explosions through runner damage events', () => {
  const scenario = buildPrimedRunnerScenario();
  const manifest = buildCriticalSlotManifest({
    right_torso: [
      {
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'PPC Capacitor',
        destroyed: false,
        explosionDamage: 15,
      },
    ],
  });
  const manifestsByUnit = new Map<string, CriticalSlotManifest>([
    ['opponent-1', manifest],
  ]);
  const events: IGameEvent[] = [];

  const next = resolveWeaponHit({
    currentState: scenario.state,
    events,
    gameId: scenario.state.gameId,
    unitId: 'player-1',
    targetId: 'opponent-1',
    weaponId: 'capacitor-crit-probe',
    weapon: createCritProbeWeapon('capacitor-crit-probe'),
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    // Hit location 3+3 = right_torso, crit trigger 4+4 = one crit.
    d6Roller: scriptedRoller([3, 3, 4, 4, 1]),
    getOrSeedManifest: () => manifest,
    manifestsByUnit,
    weaponsByUnit: new Map<string, readonly IWeapon[]>([
      ['player-1', [createCritProbeWeapon('capacitor-crit-probe')]],
      ['opponent-1', []],
    ]),
  });

  const resolved = events.find(
    (event) => event.type === GameEventType.CriticalHitResolved,
  ) as IGameEvent & { payload: ICriticalHitResolvedPayload };
  const explosionIndex = events.findIndex(
    (event) => event.type === GameEventType.AmmoExplosion,
  );
  const explosion = events[explosionIndex] as IGameEvent & {
    payload: IAmmoExplosionPayload;
  };
  const postExplosionDamage = events
    .slice(explosionIndex + 1)
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload as IDamageAppliedPayload);

  expect(resolved.payload).toMatchObject({
    componentType: 'equipment',
    componentName: 'PPC Capacitor',
    effect: 'Equipment explosion: PPC Capacitor (15 damage)',
    destroyed: true,
    explosionDamage: 15,
  });
  expect(explosion.payload).toMatchObject({
    unitId: 'opponent-1',
    location: 'right_torso',
    equipmentName: 'PPC Capacitor',
    damage: 15,
    source: 'CritInduced',
  });
  expect(explosion.payload).not.toHaveProperty('binId');
  expect(postExplosionDamage).toEqual([
    expect.objectContaining({
      location: 'right_torso',
      damage: 15,
      structureRemaining: 1,
      locationDestroyed: false,
    }),
  ]);
  expect(next.units['opponent-1'].structure.right_torso).toBe(1);
});
