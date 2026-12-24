/**
 * The families a player can only look up (docs/OWNER-DECISIONS.md): gun
 * emplacements, buildings and handheld weapons. Each has one equipment block and
 * one location. Its family module says what else it keeps.
 */
import path from 'node:path';

import type { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { BlkFamily, Unit } from '../catalog';
import type { BlkFile, BlkTags } from '../source';

import { getText, parseMulId, parseNumber, quirkFields } from '../blk-fields';
import { pick } from '../catalog';
import { Float, type JsonObject } from '../json';
import { SourceError, truncate } from '../python-values';
import { blkTechFields, eraOfYear } from '../tables';

export interface LookUpSource {
  readonly tags: BlkTags;
  readonly chassis: string;
  readonly model: string;
  readonly type: string;
  /** The equipment block as the file spells it. */
  readonly block: string;
  /** Refuses the file with a reason. */
  readonly reject: (message: string) => never;
}

export interface LookUpSpec {
  readonly unitType: UnitType;
  /** The `<UnitType>` of the source files. */
  readonly sourceType: string;
  /** The one equipment block; MegaMek ignores its case (BuildingBlock.java:148,773-779). */
  readonly equipmentBlock: string;
  readonly id: (source: LookUpSource) => string;
  /** The stated weight, which the file has to give when this is present. */
  readonly tonnage?: (source: LookUpSource) => number;
  /** The fields of this family, the equipment among them. */
  readonly fields: (source: LookUpSource) => JsonObject;
  /** Fields that come after the common ones. */
  readonly extra?: (source: LookUpSource) => JsonObject;
}

/**
 * The first equipment block MegaMek does not load for this unit. Its contents
 * would be lost, so the file is refused.
 */
function unreadBlock(
  names: Iterable<string>,
  read: string,
): string | undefined {
  return Array.from(names).find(
    (name) =>
      / equipment$/i.test(name) && name.toLowerCase() !== read.toLowerCase(),
  );
}

/** The JSON writer wants a fraction marked. */
function wrapped(value: number): number | Float {
  return Number.isInteger(value) ? value : new Float(value);
}

export function lookUpConverter(spec: LookUpSpec) {
  return ({ tags, path: sourcePath }: BlkFile): Unit | undefined => {
    if (getText(tags, 'UnitType') !== spec.sourceType) return undefined;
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
    const unread = unreadBlock(tags.keys(), spec.equipmentBlock);
    if (unread) reject(`unsupported equipment block <${unread}>`);
    const type =
      getText(tags, 'type', 'Type') ?? reject('missing required <type> tag');
    const source: LookUpSource = {
      tags,
      chassis,
      model,
      type,
      block:
        [...tags.keys()].find(
          (name) => name.toLowerCase() === spec.equipmentBlock.toLowerCase(),
        ) ?? spec.equipmentBlock,
      reject,
    };
    const role = getText(tags, 'role');

    return {
      id: spec.id(source),
      chassis,
      model,
      unitType: spec.unitType,
      ...blkTechFields(type, year),
      era: eraOfYear(year),
      year,
      tonnage: wrapped(spec.tonnage?.(source) ?? 0),
      ...spec.fields(source),
      mulId: parseMulId(tags),
      // `None` states no role.
      role: role === 'None' ? undefined : role,
      source: getText(tags, 'source'),
      ...quirkFields(tags),
      ...spec.extra?.(source),
      sourceTechType: type,
    };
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

/** What the three families share besides their conversion. */
export function lookUpFamilyFields(): Pick<
  BlkFamily,
  'manifestEntry' | 'parity' | 'fileName'
> {
  return {
    // Source names such as `Nail/Rivet Gun Tool` are not file names.
    fileName: (name: string): string => name.replace(/[\\/:*?"<>|]/g, '-'),
    manifestEntry: (unit: Unit): JsonObject => pick(unit, MANIFEST_FIELDS),
    parity: { suffix: '', targets: [] },
  };
}

/**
 * The mounts of a block: the id of the name without the suffixes MegaMek strips
 * (BLKFile.java:268-301), the name as the file writes it, and its shots or size.
 */
export function suffixedEquipment(
  tags: BlkTags,
  block: string,
  location: string,
  equipmentId: (name: string) => string,
): JsonObject[] {
  const lines = tags.get(block) ?? [];
  return (typeof lines === 'string' ? [lines] : lines).map((name) => {
    const shots = /:Shots(\d+)#$/i.exec(name)?.[1];
    const size = /:SIZE:([\d.]+)$/i.exec(name)?.[1];
    const plain = name
      .replace(/:SIZE:[\d.]+$/i, '')
      .replace(/:Shots\d+#$/i, '')
      .replace(/\((?:ST|PT)\)$/i, '');
    return {
      id: equipmentId(plain),
      name,
      location,
      shots: shots === undefined ? undefined : Number(shots),
      size: size === undefined ? undefined : wrapped(Number(size)),
    };
  });
}
