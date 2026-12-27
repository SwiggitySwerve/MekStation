import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';
import type { IResolveDamageResult } from '@/utils/gameplay/damage';

import {
  FiringArc,
  GameEventType,
  type IAmmoExplosionPayload,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  GamePhase,
} from '@/types/gameplay';
import { buildCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import type { IWeapon } from '../../ai/types';

import { applyCritAmmoExplosions } from '../phases/weaponAttackAmmoExplosions';
import { resolveWeaponHit } from '../phases/weaponAttackHitResolution';
import { buildDamageState } from '../SimulationRunnerState';
import {
  buildPrimedRunnerScenario,
  createCritProbeWeapon,
  scriptedRoller,
} from './criticalHitEvents.test-helpers';

it('cascades represented hot-loaded weapon critical explosions through runner damage events', () => {
  const scenario = buildPrimedRunnerScenario();
  const manifest = buildCriticalSlotManifest({
    right_torso: [
      {
        slotIndex: 0,
        componentType: 'weapon',
        componentName: 'LRM 20',
        weaponId: 'hot-loaded-lrm-20',
        destroyed: false,
        hotLoaded: true,
        explosionDamage: 12,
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
    weaponId: 'hot-loaded-crit-probe',
    weapon: createCritProbeWeapon('hot-loaded-crit-probe'),
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    // Hit location 3+3 = right_torso, crit trigger 4+4 = one crit.
    d6Roller: scriptedRoller([3, 3, 4, 4, 1]),
    getOrSeedManifest: () => manifest,
    manifestsByUnit,
    weaponsByUnit: new Map<string, readonly IWeapon[]>([
      ['player-1', [createCritProbeWeapon('hot-loaded-crit-probe')]],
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
    componentType: 'weapon',
    componentName: 'LRM 20',
    weaponId: 'hot-loaded-lrm-20',
    effect: 'Equipment explosion: LRM 20 (12 damage)',
    destroyed: true,
    hotLoaded: true,
    explosionDamage: 12,
  });
  expect(explosion.payload).toMatchObject({
    unitId: 'opponent-1',
    location: 'right_torso',
    equipmentName: 'LRM 20',
    damage: 12,
    source: 'CritInduced',
  });
  expect(explosion.payload).not.toHaveProperty('binId');
  expect(postExplosionDamage).toEqual([
    expect.objectContaining({
      location: 'right_torso',
      damage: 12,
      structureRemaining: 4,
      locationDestroyed: false,
    }),
  ]);
  expect(next.units['opponent-1'].structure.right_torso).toBe(4);
});

it('explodes a gun that carries explosion damage of its own, as a Gauss rifle does', () => {
  const scenario = buildPrimedRunnerScenario();
  const events: IGameEvent[] = [];
  const target = scenario.state.units['opponent-1'];
  const damageResult: IResolveDamageResult = {
    state: buildDamageState(target, GamePhase.WeaponAttack),
    result: {
      locationDamages: [],
      criticalHits: [],
      unitDestroyed: false,
    },
    criticalEvents: [
      {
        type: 'critical_hit_resolved',
        payload: {
          unitId: 'opponent-1',
          location: 'right_torso',
          slotIndex: 0,
          componentType: 'weapon',
          componentName: 'Gauss Rifle',
          weaponId: 'gauss-rifle',
          effect: 'Equipment explosion: Gauss Rifle (12 damage)',
          destroyed: true,
          explosionDamage: 12,
        },
      },
    ],
  };

  const result = applyCritAmmoExplosions({
    currentState: scenario.state,
    events,
    gameId: scenario.state.gameId,
    unitId: 'player-1',
    targetId: 'opponent-1',
    damageResult,
    d6Roller: () => 6,
    weaponsByUnit: scenario.weaponsByUnit,
    critUnitDestroyed: false,
    critDestructionCause: undefined,
  });

  expect(
    events.filter((event) => event.type === GameEventType.AmmoExplosion),
  ).toMatchObject([
    {
      payload: {
        location: 'right_torso',
        equipmentName: 'Gauss Rifle',
        damage: 12,
      },
    },
  ]);
  expect(result.currentState.units['opponent-1'].structure.right_torso).toBe(
    Math.max(0, scenario.state.units['opponent-1'].structure.right_torso - 12),
  );
});

it('cascades represented Prototype Improved Jump Jet critical explosions through runner damage events', () => {
  const scenario = buildPrimedRunnerScenario();
  const manifest = buildCriticalSlotManifest({
    right_torso: [
      {
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'ISPrototypeImprovedJumpJet',
        destroyed: false,
        explosionDamage: 10,
        explosionRequiresSecondaryEffects: true,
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
    weaponId: 'prototype-jump-jet-crit-probe',
    weapon: createCritProbeWeapon('prototype-jump-jet-crit-probe'),
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    // Hit location 3+3 = right_torso, crit trigger 4+4 = one crit.
    d6Roller: scriptedRoller([3, 3, 4, 4, 1]),
    getOrSeedManifest: () => manifest,
    manifestsByUnit,
    weaponsByUnit: new Map<string, readonly IWeapon[]>([
      ['player-1', [createCritProbeWeapon('prototype-jump-jet-crit-probe')]],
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
    componentName: 'ISPrototypeImprovedJumpJet',
    effect: 'Equipment explosion: ISPrototypeImprovedJumpJet (10 damage)',
    destroyed: true,
    explosionDamage: 10,
  });
  expect(explosion.payload).toMatchObject({
    unitId: 'opponent-1',
    location: 'right_torso',
    equipmentName: 'ISPrototypeImprovedJumpJet',
    damage: 10,
    source: 'CritInduced',
  });
  expect(explosion.payload).not.toHaveProperty('binId');
  expect(postExplosionDamage).toEqual([
    expect.objectContaining({
      location: 'right_torso',
      damage: 10,
      structureRemaining: 6,
      locationDestroyed: false,
    }),
  ]);
  expect(next.units['opponent-1'].structure.right_torso).toBe(6);
});
