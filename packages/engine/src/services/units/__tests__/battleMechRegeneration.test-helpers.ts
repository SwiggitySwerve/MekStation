import fs from 'node:fs';
import path from 'node:path';

export const root = path.join(process.cwd(), 'public');
export const catalog = path.join(root, 'data/units/battlemechs');
export const index: {
  totalUnits: number;
  units: { id: string; path: string }[];
} = JSON.parse(fs.readFileSync(path.join(catalog, 'index.json'), 'utf8'));
