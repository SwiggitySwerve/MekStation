/** What the design checks know about the equipment the 'Mech picker offers. */

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { BattleMechIntroductionYear } from '@/services/validation/rules/battlemech/BattleMechIntroductionYear';
import { RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  type IValidatableUnit,
  UnitCategory,
} from '@/types/validation/UnitValidationInterfaces';

const lookup = getEquipmentLookupService();
beforeAll(() => lookup.initialize());

const yearErrors = (equipmentId: string, introductionYear: number) => {
  const item = lookup.getById(equipmentId)!;
  const unit = {
    id: 'design',
    name: 'Design',
    unitType: UnitType.BATTLEMECH,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.EXPERIMENTAL,
    introductionYear,
    era: Era.CLAN_INVASION,
    weight: 50,
    cost: 0,
    battleValue: 0,
    mountedEquipment: [{ ...item, equipmentId, instanceId: 'one' }],
    equipmentCatalog: lookup.getDesignEquipment(),
  } as unknown as IValidatableUnit;
  return BattleMechIntroductionYear.validate({
    unit,
    unitType: UnitType.BATTLEMECH,
    unitCategory: UnitCategory.MECH,
    techBase: TechBase.INNER_SPHERE,
    options: {},
    cache: new Map(),
  }).warnings.map(({ message }) => message);
};

it("lists every item the 'Mech picker offers, and adds each id once", () => {
  const ids = lookup.getDesignEquipment().map(({ id }) => id);
  const known = new Set(ids);
  expect(
    lookup
      .getBrowserEquipment(UnitType.BATTLEMECH)
      .filter(({ id }) => !known.has(id)),
  ).toEqual([]);
  const added = ids.slice(lookup.getAllEquipment().length);
  expect(added.length).toBeGreaterThan(300);
  expect(new Set([...ids.slice(0, -added.length), ...added]).size).toBe(
    new Set(ids.slice(0, -added.length)).size + added.length,
  );
});

it('checks a hatchet as the weapon, not as its Miscellaneous record', () => {
  expect(
    lookup
      .getDesignEquipment()
      .filter(({ id }) => id === 'hatchet')
      .map(({ category }) => category),
  ).toEqual([EquipmentCategory.PHYSICAL_WEAPON]);
});

// First year by MegaMek; a design may be five years earlier.
it.each([
  ['claw', 'Claw', 3045],
  ['caseii', 'CASE II', 3064],
  ['largeshield', 'Shield (Large)', 3067],
  ['largevibroblade', 'Vibroblade (Large)', 3065],
  ['spikes', 'Spikes', 3051],
])('%s is too new for a design before its first year', (id, name, year) => {
  expect(yearErrors(id, year - 6)).toEqual([
    `${name} exists from ${year}, this design is from ${year - 6}`,
  ]);
  expect(yearErrors(id, year - 5)).toEqual([]);
});
