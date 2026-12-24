/** The real equipment catalog and unit files the BattleMech price tests read. */
import fs from 'node:fs';
import path from 'node:path';

import type { IMechCostUnit } from '../mechCost';

import {
  createEquipmentPriceLookup,
  type IPricedEquipment,
} from '../priceLookup';

const DATA = path.join(process.cwd(), 'public/data');

function catalogItems(directory: string): IPricedEquipment[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return catalogItems(file);
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      items?: IPricedEquipment[];
    };
    return parsed.items ?? [];
  });
}

export const priceOf = createEquipmentPriceLookup(
  catalogItems(path.join(DATA, 'equipment/official')),
);

export function unit(file: string): IMechCostUnit {
  return JSON.parse(
    fs.readFileSync(path.join(DATA, 'units/battlemechs', file), 'utf8'),
  ) as IMechCostUnit;
}
