/**
 * Gun emplacements (mekfiles `ge`), following BLKGunEmplacementFile.java. A file
 * states no weight, armor or movement and MegaMek sets none, so armor and
 * movement are absent and the weight is MegaMek's 0 (Entity.java:301,2033-2035).
 *
 * The source publishes different designs under one name and model (mostly Clan
 * and Inner Sphere versions), so the id and file name end in the source `type`
 * rating, which tells every one of them apart.
 */
import path from 'node:path';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { Unit } from '../catalog';
import type { JsonObject } from '../json';
import type { BlkFile } from '../source';

import {
  findTagName,
  getText,
  locationEquipment,
  parseFluff,
  parseMulId,
  parseNumber,
  quirkFields,
} from '../blk-fields';
import { blkFamily, pick } from '../catalog';
import { SourceError, truncate } from '../python-values';
import { blkTechFields, eraOfYear, unitId } from '../tables';

/** The one equipment block; MegaMek ignores its case (BuildingBlock.java:148,773-779). */
const EQUIPMENT_BLOCK = 'Guns Equipment';

/** The one location of every mount (GunEmplacement.java:81-87). */
const LOCATION = 'GUNS';

/**
 * The first equipment block MegaMek does not load for an emplacement. Its
 * contents would be lost, so the file is refused.
 */
function unreadBlock(names: Iterable<string>): string | undefined {
  return Array.from(names).find(
    (name) =>
      / equipment$/i.test(name) &&
      name.toLowerCase() !== EQUIPMENT_BLOCK.toLowerCase(),
  );
}

function convert({ tags, path: sourcePath }: BlkFile): Unit | undefined {
  if (getText(tags, 'UnitType') !== 'GunEmplacement') return undefined;
  const reject = (message: string): never => {
    throw new SourceError(`${path.basename(sourcePath)}: ${message}`);
  };
  const chassis =
    getText(tags, 'Name') ?? reject('missing required <Name> tag');
  const model = getText(tags, 'Model', 'model') ?? '';
  const year = truncate(
    parseNumber(getText(tags, 'year', 'Year')) ??
      reject('missing required <year> tag'),
  );
  const unread = unreadBlock(tags.keys());
  if (unread) reject(`unsupported equipment block <${unread}>`);
  const type =
    getText(tags, 'type', 'Type') ?? reject('missing required <type> tag');
  const tech = blkTechFields(type, year);
  const block = findTagName(tags, EQUIPMENT_BLOCK) ?? EQUIPMENT_BLOCK;
  const turret = parseNumber(getText(tags, 'turret', 'Turret'));

  return {
    id: unitId(chassis, `${model} ${type}`),
    chassis,
    model,
    unitType: UnitType.GUN_EMPLACEMENT,
    ...tech,
    era: eraOfYear(year),
    year,
    tonnage: 0,
    // Only a stated value other than 1 means none (BLKGunEmplacementFile.java:55-59).
    isTurret: turret === undefined || turret === 1,
    equipment: locationEquipment(tags, [[block, LOCATION]]),
    mulId: parseMulId(tags),
    role: getText(tags, 'role'),
    source: getText(tags, 'source'),
    ...quirkFields(tags),
    fluff: parseFluff(tags),
    sourceTechType: type,
  };
}

const MANIFEST_FIELDS = [
  'id',
  'chassis',
  'model',
  'unitType',
  'techBase',
  'era',
  'year',
  'tonnage',
  'bv',
  'role',
  'source',
  'mulId',
];

export const gunEmplacement = {
  name: 'gunemplacements',
  strictName: 'gunemplacements',
  reportName: 'gunemplacement',
  folders: ['ge'],
  convert,
  fileName: (name: string, unit: Unit): string =>
    `${name} (${String(unit.sourceTechType)})`.replace(/[\\/:*?"<>|]/g, '-'),
  manifestEntry: (unit: Unit): JsonObject => pick(unit, MANIFEST_FIELDS),
  parity: { suffix: '', targets: [] },
};

export const gunEmplacementFamily = blkFamily(gunEmplacement);
