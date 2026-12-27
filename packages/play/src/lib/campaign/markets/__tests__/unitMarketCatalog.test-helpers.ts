/** Reads a unit market row's catalog entry from the bundled data. */
import fs from 'node:fs';
import path from 'node:path';

import { parseUnitReference } from '@/types/unit/UnitIndex';

import type { IUnitMarketDesign } from '../unitMarketDesigns';

export const DATA = path.join(process.cwd(), 'public/data');
export const read = <T>(file: string): T =>
  JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8')) as T;

interface IIndexRow {
  id: string;
  chassis: string;
  model: string;
  year: number;
  techBase: string;
  path: string;
}
const index = (family: string) =>
  read<{ units: IIndexRow[] }>(`units/${family}/index.json`).units;
const units = {
  battlemechs: index('battlemechs'),
  vehicles: index('vehicles'),
  aerospace: index('aerospace'),
  infantry: index('infantry'),
  battlearmor: index('battlearmor'),
};

/** The catalog family and file a row's design is kept in. */
export function catalogEntry(design: Pick<IUnitMarketDesign, 'id'>) {
  const { id, family = 'battlemechs' } = parseUnitReference(design.id);
  const rows = units[family as keyof typeof units];
  const entry = rows.find((one) => one.id === id)!;
  const file = read<Record<string, unknown>>(`units/${family}/${entry.path}`);
  return { family, entry, file };
}
