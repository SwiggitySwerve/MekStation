import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  FiringArc,
  GameEventType,
  type ICriticalHitResolvedPayload,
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

it('keeps ambiguous RISC Laser Pulse Module criticals generic instead of guessing a linked laser', () => {
  const scenario = buildPrimedRunnerScenario();
  const manifest = buildCriticalSlotManifest({
    right_torso: [
      {
        slotIndex: 0,
        componentType: 'equipment',
        componentName: 'RISC Laser Pulse Module',
        destroyed: false,
      },
    ],
  });
  const manifestsByUnit = new Map<string, CriticalSlotManifest>([
    ['opponent-1', manifest],
  ]);
  const ambiguousTargetLasers: readonly IWeapon[] = [
    {
      id: 'medium-laser-0',
      name: 'Medium Laser',
      shortRange: 3,
      mediumRange: 6,
      longRange: 9,
      damage: 5,
      heat: 3,
      minRange: 0,
      ammoPerTon: -1,
      location: 'right_torso',
      destroyed: false,
    },
    {
      id: 'small-laser-1',
      name: 'Small Laser',
      shortRange: 1,
      mediumRange: 2,
      longRange: 3,
      damage: 3,
      heat: 1,
      minRange: 0,
      ammoPerTon: -1,
      location: 'right_torso',
      destroyed: false,
    },
  ];
  const events: IGameEvent[] = [];

  const next = resolveWeaponHit({
    currentState: scenario.state,
    events,
    gameId: scenario.state.gameId,
    unitId: 'player-1',
    targetId: 'opponent-1',
    weaponId: 'ambiguous-risc-lpm-crit-probe',
    weapon: createCritProbeWeapon('ambiguous-risc-lpm-crit-probe'),
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    d6Roller: scriptedRoller([3, 3, 4, 4, 1]),
    getOrSeedManifest: () => manifest,
    manifestsByUnit,
    weaponsByUnit: new Map<string, readonly IWeapon[]>([
      ['player-1', [createCritProbeWeapon('ambiguous-risc-lpm-crit-probe')]],
      ['opponent-1', ambiguousTargetLasers],
    ]),
  });

  const resolved = events.find(
    (event) => event.type === GameEventType.CriticalHitResolved,
  ) as IGameEvent & { payload: ICriticalHitResolvedPayload };

  expect(resolved.payload).toMatchObject({
    componentType: 'equipment',
    componentName: 'RISC Laser Pulse Module',
    effect: 'Equipment destroyed: RISC Laser Pulse Module',
    destroyed: true,
  });
  expect(resolved.payload).not.toHaveProperty('linkedCriticalWeaponId');
  expect(resolved.payload).not.toHaveProperty('linkedCriticalWeaponName');
  expect(
    events.some((event) => event.type === GameEventType.AmmoExplosion),
  ).toBe(false);
  expect(next.units['opponent-1'].componentDamage?.weaponsDestroyed).toEqual(
    [],
  );
  expect(next.units['opponent-1'].destroyedEquipment).not.toContain(
    'RISC Laser Pulse Module',
  );
});

it('spends edge_when_explosion to avoid a crit-induced ammo explosion', () => {
  const loadedBin = createAmmoBin('right-torso-loaded-bin', 5);
  const scenario = buildPrimedRunnerScenario();
  const target = scenario.state.units['opponent-1'];
  const state: IGameState = {
    ...scenario.state,
    units: {
      ...scenario.state.units,
      'opponent-1': {
        ...target,
        abilities: ['edge_when_explosion'],
        edgePointsRemaining: 1,
        ammoState: {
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
        ammoBinId: loadedBin.binId,
        destroyed: false,
      },
      {
        slotIndex: 1,
        componentType: 'heat_sink',
        componentName: 'Heat Sink',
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
    // Hit location 3+3 = right_torso, crit trigger 4+4 = one crit,
    // first slot pair hits ammo, Edge reroll redirects to the safe slot.
    d6Roller: scriptedRoller([3, 3, 4, 4, 1, 1, 1, 2]),
    getOrSeedManifest: () => manifest,
    manifestsByUnit,
    weaponsByUnit: new Map<string, readonly IWeapon[]>([
      ['player-1', [createCritProbeWeapon('ammo-crit-probe')]],
      ['opponent-1', [createAC20('ac-20-0')]],
    ]),
  });

  const resolved = events.find(
    (event) => event.type === GameEventType.CriticalHitResolved,
  ) as IGameEvent & { payload: ICriticalHitResolvedPayload };

  expect(resolved.payload).toMatchObject({
    componentType: 'heat_sink',
    slotIndex: 1,
  });
  expect(
    events.some((event) => event.type === GameEventType.AmmoExplosion),
  ).toBe(false);
  expect(next.units['opponent-1'].edgePointsRemaining).toBe(0);
  expect(
    next.units['opponent-1'].ammoState?.[loadedBin.binId].remainingRounds,
  ).toBe(5);
  expect(manifestsByUnit.get('opponent-1')?.right_torso).toEqual([
    expect.objectContaining({ slotIndex: 0, destroyed: false }),
    expect.objectContaining({ slotIndex: 1, destroyed: true }),
  ]);
});
