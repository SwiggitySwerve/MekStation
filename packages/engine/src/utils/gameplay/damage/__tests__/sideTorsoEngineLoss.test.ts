/**
 * A destroyed side torso takes its engine slots with it (MegaMek 48fcb2f64
 * TWDamageManager.java:1247-1264, Entity.java:13892-13928).
 */
import type { CombatLocation } from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { buildDefaultComponentDamageState } from '@/utils/gameplay/componentDamage';

import { type IUnitDamageState, resolveDamage } from '../../damage';

const engineSlots = (count: number, destroyed = 0) =>
  Array.from({ length: count }, (_, slotIndex) => ({
    slotIndex,
    componentType: 'engine' as const,
    componentName: 'Fusion Engine',
    destroyed: slotIndex < destroyed,
  }));

/** A unit whose left torso falls to one point, with an engine laid out as given. */
function unit(options: {
  readonly side: number;
  readonly sideHit?: number;
  readonly centerHit?: number;
}): IUnitDamageState {
  const { centerHit = 0, side, sideHit = 0 } = options;
  const points = {
    head: 9,
    center_torso: 30,
    left_torso: 1,
    right_torso: 20,
    left_arm: 10,
    right_arm: 10,
    left_leg: 20,
    right_leg: 20,
    center_torso_rear: 0,
    left_torso_rear: 0,
    right_torso_rear: 0,
  };
  const manifest: CriticalSlotManifest = {
    left_torso: engineSlots(side, sideHit),
    center_torso: engineSlots(6, centerHit),
    right_torso: engineSlots(side),
  };
  return {
    armor: { ...points, left_torso: 0 },
    rearArmor: { center_torso: 5, left_torso: 0, right_torso: 5 },
    structure: points,
    destroyedLocations: [],
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    criticalContext: {
      unitId: 'target',
      manifest,
      componentDamage: {
        ...buildDefaultComponentDamageState(),
        engineHits: centerHit + sideHit,
      },
    },
  };
}

const hit = (state: IUnitDamageState, location = 'left_torso', damage = 1) =>
  resolveDamage(state, location as CombatLocation, damage, () => 1, {
    rollCriticalHits: false,
  });

describe('losing a side torso', () => {
  it.each([
    ['Inner Sphere XL', { side: 3 }, 3, true],
    ['XXL', { side: 6 }, 6, true],
    ['Clan XL or light', { side: 2 }, 2, false],
    ['Clan XL with one center slot gone', { side: 2, centerHit: 1 }, 3, true],
    [
      'Clan XL with one of the side slots gone',
      { side: 2, sideHit: 1 },
      2,
      false,
    ],
    ['standard or compact', { side: 0 }, 0, false],
  ])('%s', (_name, layout, engineHits, destroyed) => {
    const { componentDamage, result, state } = hit(unit(layout));

    expect(componentDamage?.engineHits).toBe(engineHits);
    expect(state.destroyed).toBe(destroyed);
    expect(result.destructionCause).toBe(
      destroyed ? 'engine_destroyed' : undefined,
    );
  });

  it('records one hit per lost slot and queues no piloting check', () => {
    const { criticalEvents, manifest } = hit(unit({ side: 2, sideHit: 1 }));

    expect(criticalEvents).toEqual([
      expect.objectContaining({
        type: 'critical_hit_resolved',
        payload: expect.objectContaining({
          componentType: 'engine',
          location: 'left_torso',
          slotIndex: 1,
        }),
      }),
    ]);
    expect(manifest?.left_torso.every((slot) => slot.destroyed)).toBe(true);
  });

  it('counts a torso lost to a rear hit, and never twice', () => {
    const first = hit(unit({ side: 2 }), 'left_torso_rear');
    expect(first.componentDamage?.engineHits).toBe(2);

    const second = hit(
      {
        ...first.state,
        criticalContext: {
          unitId: 'target',
          manifest: first.manifest!,
          componentDamage: first.componentDamage!,
        },
      },
      'left_torso',
      5,
    );
    expect(second.componentDamage?.engineHits).toBe(2);
    expect(second.state.destroyed).toBe(false);
  });

  it('names the center torso when the same hit destroys that too', () => {
    const { result } = hit(unit({ side: 3 }), 'left_torso', 200);
    expect(result.destructionCause).toBe('ct_destroyed');
  });
});
