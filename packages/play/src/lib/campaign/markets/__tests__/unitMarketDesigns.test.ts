/** Every design on the unit market is a real catalog unit at its real price. */
import fs from 'node:fs';
import path from 'node:path';

import {
  CW_CLAN_INVASION_RAT,
  FS_CLAN_INVASION_RAT,
} from '@/constants/scenario/rats/clanInvasionRats';
import {
  DC_SUCCESSION_WARS_RAT,
  LC_SUCCESSION_WARS_RAT,
} from '@/constants/scenario/rats/successionWarsRats';
import {
  calculateMechCost,
  type IMechCostUnit,
} from '@/lib/unit-cost/mechCost';
import {
  createEquipmentPriceLookup,
  type IPricedEquipment,
} from '@/lib/unit-cost/priceLookup';

import { UNIT_MARKET_DESIGNS } from '../unitMarketDesigns';

const DATA = path.join(process.cwd(), 'public/data');
const read = <T>(file: string): T =>
  JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8')) as T;

function catalogItems(directory: string): IPricedEquipment[] {
  return fs
    .readdirSync(path.join(DATA, directory), { withFileTypes: true })
    .flatMap((entry) => {
      const file = path.join(directory, entry.name);
      return entry.isDirectory()
        ? catalogItems(file)
        : (read<{ items?: IPricedEquipment[] }>(file).items ?? []);
    });
}

const priceOf = createEquipmentPriceLookup(catalogItems('equipment/official'));
const { units } = read<{
  units: {
    id: string;
    chassis: string;
    model: string;
    year: number;
    techBase: string;
    path: string;
  }[];
}>('units/battlemechs/index.json');

it.each(UNIT_MARKET_DESIGNS)('$name', (design) => {
  const entry = units.find(({ id }) => id === design.id)!;
  expect({
    id: entry.id,
    name:
      entry.model === 'Unknown'
        ? entry.chassis
        : `${entry.chassis} ${entry.model}`,
    variant: entry.model === 'Unknown' ? 'Standard' : entry.model,
    year: entry.year,
    clan: entry.techBase === 'CLAN',
    ...calculateMechCost(
      read<IMechCostUnit>(`units/battlemechs/${entry.path}`),
      priceOf,
    ),
  }).toEqual({
    id: design.id,
    name: design.name,
    variant: design.variant,
    year: design.year,
    clan: design.clan,
    total: design.baseCost,
    unpriced: [],
  });
});

it('has a row for every design a faction table names', () => {
  const rows = new Set(UNIT_MARKET_DESIGNS.map(({ id }) => id));
  const named = [
    LC_SUCCESSION_WARS_RAT,
    DC_SUCCESSION_WARS_RAT,
    CW_CLAN_INVASION_RAT,
    FS_CLAN_INVASION_RAT,
  ].flatMap((table) => table.entries.map((entry) => entry.sourceUnitId));
  expect(named.filter((id) => !rows.has(id))).toEqual([]);
});
