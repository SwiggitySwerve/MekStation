/** Every design on the unit market is a real catalog unit at its real price. */
import fs from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import {
  CW_CLAN_INVASION_RAT,
  FS_CLAN_INVASION_RAT,
} from '@/constants/scenario/rats/clanInvasionRats';
import {
  DC_SUCCESSION_WARS_RAT,
  LC_SUCCESSION_WARS_RAT,
} from '@/constants/scenario/rats/successionWarsRats';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { unitPriceTech } from '@/lib/finances/equipmentPrice';
import {
  createEquipmentPriceLookup,
  type IPricedEquipment,
} from '@/lib/unit-cost/priceLookup';
import { calculateUnitCost } from '@/lib/unit-cost/unitCost';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { unitPriceGroup } from '@/types/campaign/options/priceGroups';
import {
  formatUnitReference,
  parseUnitReference,
} from '@/types/unit/UnitIndex';

import { crewTradeOf } from '../../personnel/crewTrade';
import {
  UNIT_MARKET_DESIGNS,
  type IUnitMarketDesign,
} from '../unitMarketDesigns';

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
function catalogEntry(design: IUnitMarketDesign) {
  const { id, family = 'battlemechs' } = parseUnitReference(design.id);
  const rows = units[family as keyof typeof units];
  const entry = rows.find((one) => one.id === id)!;
  const file = read<Record<string, unknown>>(`units/${family}/${entry.path}`);
  return { family, entry, file };
}

it.each(UNIT_MARKET_DESIGNS)('$name', (design) => {
  const { family, entry, file } = catalogEntry(design);
  const standard = entry.model === 'Unknown' || !entry.model;
  // The price settings read the same from the row as from the unit file.
  expect([unitPriceGroup(design), unitPriceTech(design)]).toEqual([
    unitPriceGroup(file),
    unitPriceTech(file),
  ]);
  expect({
    id: formatUnitReference(entry.id, family),
    name: standard ? entry.chassis : `${entry.chassis} ${entry.model}`,
    variant: standard ? 'Standard' : entry.model,
    year: entry.year,
    clan: entry.techBase === 'CLAN',
    ...calculateUnitCost(file, priceOf),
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

// A campaign crews one with a trade its personnel market hires, and fields it.
const CREW_TRADES = {
  fighter: CampaignPersonnelRole.AEROSPACE_PILOT,
  civilian: CampaignPersonnelRole.VEHICLE_DRIVER,
  infantry: CampaignPersonnelRole.SOLDIER,
  battleArmor: CampaignPersonnelRole.BATTLE_ARMOUR,
};

it.each(UNIT_MARKET_DESIGNS.filter((one) => one.kind in CREW_TRADES))(
  'a bought $name can be crewed and fielded',
  (design) => {
    const { file } = catalogEntry(design);
    expect(crewTradeOf(file)).toBe(
      CREW_TRADES[design.kind as keyof typeof CREW_TRADES],
    );
    expect(() => adaptUnitFromData(file as unknown as IFullUnit)).not.toThrow();
  },
);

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
