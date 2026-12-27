/** Every design on the unit market is a real catalog unit at its real price. */
import fs from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { unitPriceTech } from '@/lib/finances/equipmentPrice';
import {
  createEquipmentPriceLookup,
  type IPricedEquipment,
} from '@/lib/unit-cost/priceLookup';
import { calculateUnitCost } from '@/lib/unit-cost/unitCost';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { unitPriceGroup } from '@/types/campaign/options/priceGroups';
import { formatUnitReference } from '@/types/unit/UnitIndex';

import { crewTradeOf } from '../../personnel/crewTrade';
import { UNIT_MARKET_DESIGNS } from '../unitMarketDesigns';
import { catalogEntry, DATA, read } from './unitMarketCatalog.test-helpers';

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
  conventionalFighter: CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT,
  smallCraft: CampaignPersonnelRole.VESSEL_PILOT,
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
