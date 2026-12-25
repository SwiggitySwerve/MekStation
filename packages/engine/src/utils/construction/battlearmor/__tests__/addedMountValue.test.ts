import type { IEquipmentItem } from '@/types/equipment';

import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { EquipmentCategory } from '@/types/equipment';
import {
  createBattleArmorMountedEquipment,
  createDefaultBattleArmorState,
} from '@/unit-editor/battleArmorState';

import { buildBattleArmorBVInput } from '../battleArmorBVAdapter';

const state = createDefaultBattleArmorState({ chassis: 'Added', model: 'T' });

/** What the Battle Value of a suit is worked out from, with these items added. */
function input(...ids: readonly (readonly [string, EquipmentCategory])[]) {
  return buildBattleArmorBVInput({
    ...state,
    equipment: ids.map(([id, category], i) =>
      createBattleArmorMountedEquipment(
        { id, name: id, category } as IEquipmentItem,
        `added-${i}`,
        BattleArmorLocation.BODY,
      ),
    ),
  });
}

// BattleArmorBVCalculator.java:285-304 (48fcb2f64).
it.each([
  ['baisangelecmsuite-registry', 2],
  ['is-ba-ecm-registry', 1],
  ['cl-ba-ecm-registry', 1],
  ['active-probe-light', 1],
  ['improved-sensors', 1],
  ['climprovedsensors-registry', 1],
])('counts an added %s as %i points of defence', (id, points) => {
  expect(input([id, EquipmentCategory.ELECTRONICS]).defensiveEquipmentBV).toBe(
    points,
  );
});

// BattleArmorBVCalculator.java:310-320; BVCalculator.java:943.
it('counts an added anti-missile system as defence, not as a weapon', () => {
  const { defensiveEquipmentBV, weapons } = input([
    'isbaapds-registry',
    EquipmentCategory.BALLISTIC_WEAPON,
  ]);
  expect(defensiveEquipmentBV).toBeGreaterThan(0);
  expect(weapons).toEqual([]);
});

// BVCalculator.java:1189-1243: rounds count for the launcher that fires them.
it.each([
  ['ba-srm2', 'isbasrm2-registry', 'SRM:2'],
  ['ba-advanced-srm-3', 'advancedsrm3', 'SRM_ADVANCED:3'],
  ['mrm-4', 'bamrm4', 'MRM:4'],
  ['compact-narc-ammo', 'bacompactnarc', 'NARC:4'],
  ['ba-ammo-lrm-5', 'isbalrm5-registry', 'LRM:5'],
])('joins an added %s to its launcher %s', (ammo, launcher, pool) => {
  const result = input(
    [launcher, EquipmentCategory.MISSILE_WEAPON],
    [ammo, EquipmentCategory.AMMUNITION],
  );
  expect(result.unresolvedEquipment).toEqual([]);
  expect(result.ammo?.map((bin) => bin.id)).toEqual([pool]);
});

// BVCalculator.java:1225-1232: a one-shot launcher takes no bin.
it('keeps an added one-shot launcher out of the ammunition cap', () => {
  expect(
    input(['isbasrm2os-registry', EquipmentCategory.MISSILE_WEAPON])
      .ammoCapBVByPool,
  ).toEqual({});
});
