/**
 * Gun emplacements (mekfiles `ge`), following BLKGunEmplacementFile.java. A file
 * states no weight, armor or movement and MegaMek sets none, so armor and
 * movement are absent and the weight is MegaMek's 0 (Entity.java:301,2033-2035).
 *
 * The source publishes different designs under one name and model (mostly Clan
 * and Inner Sphere versions), so the id and file name end in the source `type`
 * rating, which tells every one of them apart.
 */
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { Unit } from '../catalog';

import {
  locationEquipment,
  parseFluff,
  parseNumber,
  getText,
} from '../blk-fields';
import { blkFamily } from '../catalog';
import { unitId } from '../tables';
import { lookUpConverter, lookUpFamilyFields } from './lookup-only';

/** The one location of every mount (GunEmplacement.java:81-87). */
const LOCATION = 'GUNS';

const convert = lookUpConverter({
  unitType: UnitType.GUN_EMPLACEMENT,
  sourceType: 'GunEmplacement',
  equipmentBlock: 'Guns Equipment',
  id: ({ chassis, model, type }) => unitId(chassis, `${model} ${type}`),
  fields: ({ tags, block }) => {
    const turret = parseNumber(getText(tags, 'turret', 'Turret'));
    return {
      // Only a stated value other than 1 means none (BLKGunEmplacementFile.java:55-59).
      isTurret: turret === undefined || turret === 1,
      equipment: locationEquipment(tags, [[block, LOCATION]]),
    };
  },
  extra: ({ tags }) => ({ fluff: parseFluff(tags) }),
});

export const gunEmplacement = {
  name: 'gunemplacements',
  strictName: 'gunemplacements',
  reportName: 'gunemplacement',
  folders: ['ge'],
  convert,
  ...lookUpFamilyFields(),
  fileName: (name: string, unit: Unit): string =>
    `${name} (${String(unit.sourceTechType)})`.replace(/[\\/:*?"<>|]/g, '-'),
};

export const gunEmplacementFamily = blkFamily(gunEmplacement);
