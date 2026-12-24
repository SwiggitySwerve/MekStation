import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBV/catalogData';

import type { IPricedEquipment } from '../priceLookup';

import { UNPRICED_ITEMS } from '../unpricedItems';

const items = [
  ...ELECTRONICS_CATALOG_FILES,
  ...MISCELLANEOUS_CATALOG_FILES,
  ...AMMUNITION_CATALOG_FILES,
  ...WEAPON_CATALOG_FILES,
].flatMap((file) => (file.items ?? []) as unknown as IPricedEquipment[]);
const listed = new Set(UNPRICED_ITEMS.flatMap((group) => group.ids));
/** Ids with a price on any entry: physical.json shares ids with the list that prices them. */
const pricedIds = new Set(
  items
    .filter((item) => (item.costCBills ?? item.costPerTon ?? 0) > 0)
    .map((item) => item.id),
);

describe('equipment catalog prices', () => {
  it('gives every item a price or a stated reason', () => {
    const silent = items.filter(
      (item) => !pricedIds.has(item.id) && !listed.has(item.id),
    );
    expect(silent.map((item) => item.id)).toEqual([]);
  });

  it('lists no item that has a price, and none that is gone', () => {
    const ids = new Set(items.map((item) => item.id));
    expect(
      Array.from(listed).filter((id) => !ids.has(id) || pricedIds.has(id)),
    ).toEqual([]);
  });

  it.each([
    ['ac-5-ap-ammo', 18000],
    ['lrm-fragmentation-ammo', 60000],
    ['lrm-swarm-ammo', 60000],
    ['light-mg-ammo', 500],
    ['srm-fragmentation-ammo', 54000],
    ['srm-tandem-charge-ammo', 135000],
  ])('prices a ton of %s as MegaMek does', (id, price) => {
    expect(items.find((item) => item.id === id)?.costPerTon).toBe(price);
  });
});
