import type { IEquipmentItem } from '@/types/equipment/EquipmentItem';
/**
 * When a design that is not mixed technology is refused the other side's
 * equipment. The verdicts were checked against MegaMek 0.51.01.17 on a
 * Manticore tank and a Wasp carrying a Clan ER medium laser: refused at
 * "IS Level 1", accepted at "IS Level 2" and as mixed technology.
 */
import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { VehicleUnitHandler } from '@/services/units/handlers/VehicleUnitHandler';
import { BattleMechAmmoTechLevel } from '@/services/validation/rules/battlemech/BattleMechAmmoTechLevel';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { type IValidatableUnit } from '@/types/validation/UnitValidationInterfaces';

import { validateAerospaceSource } from '../aerospace/sourceValidation';

const REFUSAL = /is Clan technology/;

const tank = (type: string): IBlkDocument => ({
  blockVersion: 1,
  version: 'MAM0',
  unitType: 'Tank',
  mappedUnitType: UnitType.VEHICLE,
  name: 'Mixing',
  model: '',
  year: 3100,
  type,
  tonnage: 60,
  cruiseMP: 4,
  motionType: 'Tracked',
  armor: [10, 10, 10, 10, 10],
  equipmentByLocation: { Front: ['CLERMediumLaser'] },
  rawTags: {},
});

function tankRefusals(type: string): string[] {
  const handler = new VehicleUnitHandler();
  const parsed = handler.parse(tank(type));
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
  return handler
    .validate(parsed.data.unit)
    .errors.filter((error) => REFUSAL.test(error));
}

const craftRefusals = (unitType: string, type: string): string[] =>
  validateAerospaceSource({
    unitType,
    tonnage: 50,
    year: 3100,
    type,
    armor: [10, 10, 10, 10],
    rawTags: { 'Nose Equipment': ['CLERMediumLaser'] },
  }).filter((error) => REFUSAL.test(error));

const clanLaser = {
  id: 'clan-er-medium-laser',
  name: 'ER Medium Laser',
  category: EquipmentCategory.ENERGY_WEAPON,
  techBase: TechBase.CLAN,
  rulesLevel: RulesLevel.STANDARD,
} as IEquipmentItem;

function mechRefusals(overrides: Partial<IValidatableUnit>): string[] {
  const unit = {
    unitType: UnitType.BATTLEMECH,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.INTRODUCTORY,
    introductionYear: 3100,
    mountedEquipment: [{ equipmentId: clanLaser.id, weight: 1 }],
    equipmentCatalog: [clanLaser],
    ...overrides,
  } as IValidatableUnit;
  const context = { unit, options: {} } as Parameters<
    typeof BattleMechAmmoTechLevel.validate
  >[0];
  return BattleMechAmmoTechLevel.validate(context)
    .errors.map((error) => error.message)
    .filter((message) => REFUSAL.test(message));
}

describe('mixed technology', () => {
  it('refuses Clan equipment on an Introductory tank that is not mixed', () => {
    // TestEntity.java:1248-1303: Introductory no longer covers the design, so
    // every item of the other technology base is listed.
    expect(tankRefusals('IS Level 1')).toEqual([
      expect.stringContaining('ER Medium Laser'),
    ]);
  });

  it.each(['IS Level 2', 'IS Level 3', 'Mixed (IS Chassis)'])(
    'accepts the same tank declared %s, as MegaMek does',
    (type) => expect(tankRefusals(type)).toEqual([]),
  );

  it.each(['Aero', 'ConvFighter', 'Small Craft', 'Dropship'])(
    'refuses it on an Introductory %s',
    (unit) => {
      expect(craftRefusals(unit, 'IS Level 1')).toHaveLength(1);
      expect(craftRefusals(unit, 'IS Level 2')).toEqual([]);
      expect(craftRefusals(unit, 'Mixed (IS Chassis)')).toEqual([]);
    },
  );

  it('refuses it on an Introductory BattleMech that is not mixed', () => {
    expect(mechRefusals({})).toHaveLength(1);
    expect(mechRefusals({ rulesLevel: RulesLevel.STANDARD })).toEqual([]);
    expect(mechRefusals({ techBaseMode: TechBaseMode.MIXED })).toEqual([]);
  });
});
