import { catalogUnitById } from '@/__tests__/helpers/catalogUnits.test-helpers';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';

import { isDefinitionForFamily } from '../definitionTypes';
import { mapEquipmentWithDiagnostics } from '../equipmentMapping';
import { mountedDefinitionFields } from '../mountedDefinitionFields';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
  expect(getEquipmentLookupService().getDataSource()).toBe('json');
  expect(getEquipmentRegistry().isReady()).toBe(true);
});

it('keeps an absent marker undefined, retains false and rejects a nonboolean marker', () => {
  const unit = catalogUnitById('warhammer-whm-6r');
  const parsed = UnitContract.parse(unit);
  if (!isDefinitionForFamily('battlemechs', parsed))
    throw new Error('Expected mech');
  expect(parsed.equipment[0].isAmmo).toBeUndefined();
  const withFalse = UnitContract.parse({
    ...unit,
    equipment: [{ ...parsed.equipment[0], isAmmo: false }],
  });
  if (!isDefinitionForFamily('battlemechs', withFalse))
    throw new Error('Expected mech');
  expect(withFalse.equipment[0].isAmmo).toBe(false);
  expect(() =>
    UnitContract.parse({
      ...unit,
      equipment: [{ ...parsed.equipment[0], isAmmo: 'true' }],
    }),
  ).toThrow();
});

it.each([false, true])(
  'binds category to occupied cells even when category totals match (reverse: %s)',
  (reverse) => {
    const source = [
      {
        id: 'mrm-20',
        location: 'LEFT_TORSO',
        slots: [0],
        isAmmo: true,
        isRearMounted: true,
        isOmniPodMounted: true,
        isRemovable: false,
        linkedAmmo: 'external-link',
      },
      { id: 'mrm-20', location: 'LEFT_TORSO', slots: [1, 2, 3], isAmmo: false },
    ];
    if (reverse) source.reverse();
    const state = mapEquipmentWithDiagnostics(
      source,
      TechBase.INNER_SPHERE,
      TechBaseMode.INNER_SPHERE,
      { LEFT_TORSO: ['IS MRM 20 Ammo', 'MRM 20', 'MRM 20', 'MRM 20'] },
      55,
    ).equipment;
    expect(state).toHaveLength(2);
    expect(state.map((item) => item.category).sort()).toEqual(
      [EquipmentCategory.AMMUNITION, EquipmentCategory.MISSILE_WEAPON].sort(),
    );
    expect(state.find((item) => item.slots?.includes(0))).toMatchObject({
      equipmentId: 'mrm-20',
      category: EquipmentCategory.AMMUNITION,
      weight: 1,
      criticalSlots: 1,
      heat: 0,
      isRearMounted: true,
      isOmniPodMounted: true,
      isRemovable: false,
      linkedAmmoId: 'external-link',
    });
    expect(state.find((item) => item.slots?.includes(1))).toMatchObject({
      equipmentId: 'mrm-20',
      category: EquipmentCategory.MISSILE_WEAPON,
      criticalSlots: 3,
    });
    expect(
      state.every((item) => item.location === MechLocation.LEFT_TORSO),
    ).toBe(true);
  },
);

it.each([
  { slots: [], tokens: ['IS MRM 20 Ammo'] },
  { slots: [8], tokens: ['IS MRM 20 Ammo'] },
  { slots: [0, 1], tokens: ['IS MRM 20 Ammo', 'MRM 20'] },
])(
  'does not infer category from an incomplete or conflicting placement: %j',
  ({ slots, tokens }) => {
    const items = mapEquipmentWithDiagnostics(
      [{ id: 'mrm-20', location: 'LEFT_TORSO', slots }],
      TechBase.INNER_SPHERE,
      TechBaseMode.INNER_SPHERE,
      { LEFT_TORSO: tokens },
      55,
    ).equipment;
    expect(items[0].category).toBe(EquipmentCategory.MISSILE_WEAPON);
  },
);

it('rejects a discriminator whose category has no catalog record', () => {
  expect(
    () =>
      mapEquipmentWithDiagnostics(
        [{ id: 'medium-laser', location: 'LEFT_ARM', isAmmo: true }],
        TechBase.INNER_SPHERE,
        TechBaseMode.INNER_SPHERE,
        undefined,
        55,
      ).equipment,
  ).toThrow(/ammunition definition/i);
});

it('projects a shared-ID ammo record with zero heat', () => {
  const definition = getEquipmentLookupService().getMountedById('mrm-20', true);
  if (!definition) throw new Error('Missing ammo');
  expect(mountedDefinitionFields(definition)).toMatchObject({
    category: EquipmentCategory.AMMUNITION,
    heat: 0,
  });
});
