import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IUnitIndexEntry } from '@/services/core/types';
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import {
  mapRawIndexRows,
  type RawUnitIndexEntry,
} from '@/services/units/unitIndexMapper';
import { parseUnitReference, type UnitFamily } from '@/types/unit/UnitIndex';

const indexes = new Map<UnitFamily, readonly IUnitIndexEntry[]>();

function readPublicJson(sitePath: string): unknown {
  return JSON.parse(
    readFileSync(path.join(process.cwd(), 'public', sitePath), 'utf8'),
  );
}

/** The committed index rows of one unit family, in file order. */
export function readCatalogIndex(
  family: UnitFamily = 'battlemechs',
): readonly IUnitIndexEntry[] {
  let entries = indexes.get(family);
  if (!entries) {
    const { units } = readPublicJson(`data/units/${family}/index.json`) as {
      units: RawUnitIndexEntry[];
    };
    entries = mapRawIndexRows(units, family);
    indexes.set(family, entries);
  }
  return entries;
}

/**
 * One committed catalogue unit, read from disk as a fresh object. The engine
 * itself never reads files, so its tests use this and not the server's reader.
 * A test that knows the file name reads it with `readCatalogUnit` (catalogBattle.ts).
 * Throws when the catalogue has no such unit.
 */
export function catalogUnitById(
  reference: string,
  family?: UnitFamily,
): IFullUnit {
  const parsed = parseUnitReference(reference, family);
  const unitFamily = parsed.family ?? 'battlemechs';
  const entry = readCatalogIndex(unitFamily).find(({ id }) => id === parsed.id);
  if (!entry) throw new Error(`No ${unitFamily} unit "${parsed.id}"`);
  return readPublicJson(entry.filePath) as IFullUnit;
}

/** `catalogUnitById` for a fixture that must hold a document. */
export function requiredCatalogUnit(reference: string): IFullUnit {
  const unit = catalogUnitById(reference);
  if (!unit) throw new Error(`Missing fixture ${reference}`);
  return unit;
}
