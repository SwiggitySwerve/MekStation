/**
 * Handheld weapons (mekfiles `handheld`), following BLKHandheldWeaponFile.java.
 * `<armor>` is the armor points of the one location, `Gun` (:62-66,
 * HandheldWeapon.java:100-102). No file states heat sinks and the loader reads
 * none. The long description texts are left out.
 */
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { parseNumber, getText } from '../blk-fields';
import { blkFamily } from '../catalog';
import { equipmentId, unitId } from '../tables';
import {
  lookUpConverter,
  lookUpFamilyFields,
  suffixedEquipment,
} from './lookup-only';

const convert = lookUpConverter({
  unitType: UnitType.HANDHELD_WEAPON,
  sourceType: 'HandheldWeapon',
  equipmentBlock: 'Gun Equipment',
  id: ({ chassis, model }) => unitId(chassis, model),
  tonnage: ({ tags, reject }) =>
    parseNumber(getText(tags, 'tonnage')) ??
    reject('missing required <tonnage> tag'),
  fields: ({ tags, block, reject }) => ({
    armorPoints:
      parseNumber(getText(tags, 'armor')) ??
      reject('missing required <armor> tag'),
    equipment: suffixedEquipment(tags, block, 'GUN', equipmentId),
  }),
});

export const handheld = {
  name: 'handheld',
  strictName: 'handheld',
  reportName: 'handheld',
  folders: ['handheld'],
  convert,
  ...lookUpFamilyFields(),
};

export const handheldFamily = blkFamily(handheld);
