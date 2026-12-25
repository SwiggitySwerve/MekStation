/** The enemy's table after 3061: the general designs built since, and no others. */
import fs from 'node:fs';
import path from 'node:path';

import type { IRATEntry } from '@/constants/scenario/rats/ratTypes';

import { Faction, getRAT } from '@/constants/scenario/rats';
import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';
import { Era } from '@/types/temporal/Era';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import { fieldedUnitTable } from '../factionUnitTables';

const CATALOG = path.resolve(process.cwd(), 'public/data/units/battlemechs');
const readJson = <T>(file: string): T =>
  JSON.parse(fs.readFileSync(path.join(CATALOG, file), 'utf8')) as T;
const catalog = new Map(
  readJson<{
    units: {
      id: string;
      path: string;
      year: number;
      techBase: string;
      chassis: string;
      model: string;
    }[];
  }>('index.json').units.map((unit) => [unit.id, unit]),
);

/** The table as it was before later designs were added. */
function clanInvasion(faction: Faction, year: number): readonly IRATEntry[] {
  return getRAT(faction, Era.CLAN_INVASION).entries.filter(
    ({ introductionYear }) => (introductionYear ?? 0) <= year,
  );
}

const ENEMIES = [
  ['Steiner', Faction.LYRAN_COMMONWEALTH, 'INNER_SPHERE'],
  ['Davion', Faction.FEDERATED_SUNS, 'INNER_SPHERE'],
  ['Kurita', Faction.DRACONIS_COMBINE, 'INNER_SPHERE'],
  ['Liao', Faction.PIRATES, 'INNER_SPHERE'],
  ['Wolf', Faction.CLAN_WOLF, 'CLAN'],
  ['Ghost Bear', Faction.CLAN_WOLF, 'CLAN'],
] as const;

it.each(ENEMIES)(
  'leaves the %s table entry for entry up to 3061',
  (enemy, faction) => {
    for (const year of [3025, 3050, 3061])
      expect(fieldedUnitTable(enemy, year).entries).toEqual(
        clanInvasion(faction, year),
      );
  },
);

it.each(ENEMIES)(
  'adds to %s the general designs built from 3062 to the year',
  (enemy, faction, techBase) => {
    for (const year of [3062, 3067, 3150]) {
      const { entries } = fieldedUnitTable(enemy, year);
      const old = clanInvasion(faction, year);
      expect(entries.slice(0, old.length)).toEqual(old);
      const added = entries.slice(old.length);
      expect(added.map(({ sourceUnitId }) => sourceUnitId)).toEqual(
        UNIT_MARKET_DESIGNS.filter(
          (design) =>
            design.year >= 3062 &&
            design.year <= year &&
            design.clan === (techBase === 'CLAN') &&
            !design.tableOnly &&
            design.kind === 'mech',
        ).map(({ id }) => id),
      );
      for (const entry of added) {
        const listed = catalog.get(entry.sourceUnitId)!;
        const file = readJson<{ tonnage: number }>(listed.path);
        expect(entry).toMatchObject({
          chassis: listed.chassis,
          introductionYear: listed.year,
          tonnage: file.tonnage,
          bv: calculateUnitBV(file),
        });
        expect(listed.techBase).toBe(techBase);
      }
    }
  },
);
