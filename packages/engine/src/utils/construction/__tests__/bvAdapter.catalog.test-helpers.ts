import { readFileSync } from 'fs';
import * as path from 'path';

import { type UnitData } from '../bvAdapter';

export const base = path.resolve(
  process.cwd(),
  'public/data/units/battlemechs',
);

export const index: { units: { id: string; path: string }[] } = JSON.parse(
  readFileSync(path.join(base, 'index.json'), 'utf8'),
);

export const load = (entry: { path: string }): UnitData =>
  JSON.parse(readFileSync(path.join(base, entry.path), 'utf8'));

export const fixture = (id: string) => {
  const entry = index.units.find((unit) => unit.id === id);
  if (!entry) throw new Error(`Missing fixture ${id}`);
  return load(entry);
};
