/**
 * Catalog fixture shared by the engine and record-sheet cases of the infantry
 * carrying weight tests.
 */

import fs from 'node:fs';
import path from 'node:path';

import { UnitContract, type IUnitContract } from '@/types/contracts';

const INFANTRY_DIR = path.join(process.cwd(), 'public/data/units/infantry');

const INFANTRY_INDEX = JSON.parse(
  fs.readFileSync(path.join(INFANTRY_DIR, 'index.json'), 'utf8'),
) as { units: ReadonlyArray<{ id: string; path: string }> };

export function loadCatalogInfantry(id: string): IUnitContract {
  const entry = INFANTRY_INDEX.units.find((u) => u.id === id);
  if (!entry) throw new Error(`Missing catalog infantry fixture: ${id}`);
  const raw = JSON.parse(
    fs.readFileSync(path.join(INFANTRY_DIR, entry.path), 'utf8'),
  );
  return UnitContract.parse(raw);
}
