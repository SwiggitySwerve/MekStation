/**
 * Advanced buildings (mekfiles `advancedbuildings`), following
 * BLKStructureFile.java:60-141. `<armor>` and `<cf>` are the armor points and
 * construction factor of each floor. MegaMek sets no weight, so it is its 0.
 * The two `<height>` blocks of a file agree. The long description texts are
 * left out.
 */
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { getText, parseNumber } from '../blk-fields';
import { blkFamily } from '../catalog';
import { equipmentId, unitId } from '../tables';
import {
  lookUpConverter,
  lookUpFamilyFields,
  suffixedEquipment,
  type LookUpSource,
} from './lookup-only';

/** `<building_type>` is the ordinal of BuildingType.java:43-48,108-113. */
const TYPES: Readonly<Record<number, string>> = {
  1: 'Light',
  2: 'Medium',
  3: 'Heavy',
  4: 'Hardened',
  5: 'Wall',
};

/** `<building_class>`, named as IBuilding.java:67-70,259-265 names it. */
const CLASSES: Readonly<Record<number, string>> = {
  0: 'Building',
  1: 'Hangar',
  2: 'Fortress',
  3: 'Gun Emplacement',
};

function stated({ tags, reject }: LookUpSource, tag: string): number {
  return (
    parseNumber(getText(tags, tag)) ?? reject(`missing required <${tag}> tag`)
  );
}

function named(
  source: LookUpSource,
  tag: string,
  names: Readonly<Record<number, string>>,
): string {
  const code = stated(source, tag);
  return names[code] ?? source.reject(`unknown <${tag}> ${code}`);
}

const convert = lookUpConverter({
  unitType: UnitType.BUILDING,
  sourceType: 'BuildingEntity',
  // One hex with one floor; a design with more would be refused.
  equipmentBlock: 'Level 0 0.0,0.0,0.0 Equipment',
  id: ({ chassis, model }) => unitId(chassis, model),
  fields: (source) => ({
    buildingType: named(source, 'building_type', TYPES),
    buildingClass: named(source, 'building_class', CLASSES),
    height: stated(source, 'height'),
    constructionFactor: stated(source, 'cf'),
    armorPoints: stated(source, 'armor'),
    equipment: suffixedEquipment(
      source.tags,
      source.block,
      'Level 0',
      equipmentId,
    ),
  }),
});

export const building = {
  name: 'buildings',
  strictName: 'buildings',
  reportName: 'building',
  folders: ['advancedbuildings'],
  convert,
  ...lookUpFamilyFields(),
};

export const buildingFamily = blkFamily(building);
