/**
 * Behavior-class coverage for runner physical attacks that are supported by
 * the shared physical-attack rules but historically skipped by the runner.
 */

import {
  GameEventType,
  GamePhase,
  type ICriticalHitResolvedPayload,
} from '@/types/gameplay';
import {
  buildCriticalSlotManifest,
  type CriticalSlotManifest,
} from '@/utils/gameplay/criticalHitResolution';

import {
  createState,
  scriptedD6Random,
  runPhase,
} from './physicalAttackRunner.behavior.test-helpers';

const LOST_ON_PUNCH = {
  attackType: 'punch',
  location: 'right_arm',
  componentName: 'Claw',
  flag: 'rightArmHasClaw',
  rolls: [6, 6, 5],
} as const;
const LOST_ON_KICK = {
  attackType: 'kick',
  location: 'right_leg',
  componentName: 'Talons',
  flag: 'rightLegHasTalons',
  rolls: [6, 6, 1],
} as const;

it.each([
  { ...LOST_ON_PUNCH, state: 'missing' },
  { ...LOST_ON_PUNCH, state: 'breached' },
  { ...LOST_ON_KICK, state: 'missing' },
  { ...LOST_ON_KICK, state: 'breached' },
])(
  'emits source-$state $componentName lifecycle events and removes the represented modifier',
  ({ attackType, location, componentName, flag, rolls, state }) => {
    const lost = { destroyed: false, [state]: true };
    const manifestsByUnit = new Map<string, CriticalSlotManifest>([
      [
        'opponent-1',
        buildCriticalSlotManifest({
          [location]: [
            {
              slotIndex: 0,
              componentType: 'equipment',
              componentName,
              ...lost,
            },
          ],
        }),
      ],
    ]);
    const { events, result } = runPhase(attackType, {
      target: { [flag]: true },
      manifestsByUnit,
      random: scriptedD6Random(rolls),
    });

    const critical = events.find(
      (event) =>
        event.type === GameEventType.CriticalHitResolved &&
        (event.payload as ICriticalHitResolvedPayload).componentName ===
          componentName,
    );
    const componentDestroyed = events.find(
      (event) =>
        event.type === GameEventType.ComponentDestroyed &&
        (event.payload as ICriticalHitResolvedPayload).componentName ===
          componentName,
    );

    expect(critical?.phase).toBe(GamePhase.PhysicalAttack);
    expect(critical?.payload).toMatchObject({
      unitId: 'opponent-1',
      location,
      componentType: 'equipment',
      componentName,
      ...lost,
    });
    expect(componentDestroyed).toBeUndefined();
    expect(result.units['opponent-1'][flag]).toBe(false);
    expect(manifestsByUnit.get('opponent-1')?.[location]?.[0]).toMatchObject(
      lost,
    );
  },
);

it.each([
  { ...LOST_ON_PUNCH, noun: 'claw' },
  { ...LOST_ON_KICK, noun: 'talon' },
])(
  'emits physical-phase $noun equipment criticals and removes the hit $noun modifier',
  ({ attackType, location, componentName, flag, rolls }) => {
    const manifestsByUnit = new Map<string, CriticalSlotManifest>([
      [
        'opponent-1',
        buildCriticalSlotManifest({
          [location]: [
            {
              slotIndex: 0,
              componentType: 'equipment',
              componentName,
              destroyed: false,
            },
          ],
        }),
      ],
    ]);
    const { events, result } = runPhase(attackType, {
      target: {
        armor: {
          ...createState().units['opponent-1'].armor,
          [location]: 0,
        },
        [flag]: true,
      },
      manifestsByUnit,
      // to-hit 6+6, the hit location die, crit trigger 4+4,
      // slot selection 1 = the equipment slot.
      random: scriptedD6Random([...rolls, 4, 4, 1]),
    });

    const critical = events.find(
      (event) =>
        event.type === GameEventType.CriticalHitResolved &&
        (event.payload as ICriticalHitResolvedPayload).componentName ===
          componentName,
    );

    expect(critical?.phase).toBe(GamePhase.PhysicalAttack);
    expect(critical?.payload).toMatchObject({
      unitId: 'opponent-1',
      location,
      componentType: 'equipment',
      componentName,
      destroyed: true,
    });
    expect(result.units['opponent-1'][flag]).toBe(false);
  },
);
