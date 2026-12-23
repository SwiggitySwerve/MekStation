/** The quirk catalog names every quirk a published unit carries. */
import type { IUnitContract } from '@/types/contracts';

import {
  readCatalogUnit,
  catalogUnitFiles,
} from '@/engine/__tests__/catalogBattle';
import {
  findQuirk,
  nativeQuirkId,
  QUIRK_CATALOG,
} from '@/utils/gameplay/quirkModifiers';

type IQuirkedFile = Pick<IUnitContract, 'quirks' | 'weaponQuirks'>;

it('knows every quirk of the published BattleMechs, vehicles and fighters', () => {
  const unknown = new Set<string>();
  let carried = 0;
  for (const family of ['battlemechs', 'vehicles', 'aerospace']) {
    for (const file of catalogUnitFiles(family)) {
      const { quirks, weaponQuirks } = readCatalogUnit(file) as IQuirkedFile;
      for (const id of [
        ...(quirks ?? []),
        ...Object.values(weaponQuirks ?? {}).flat(),
      ]) {
        carried += 1;
        if (!findQuirk(id)) unknown.add(id);
      }
    }
  }
  expect([...unknown]).toEqual([]);
  expect(carried).toBeGreaterThan(5000);
});

it('gives a unit file the id that reads back as the same quirk', () => {
  expect(nativeQuirkId('easy_to_pilot')).toBe('easy_pilot');
  for (const entry of Object.values(QUIRK_CATALOG)) {
    expect(findQuirk(nativeQuirkId(entry.id))).toBe(entry);
  }
});
