import fs from 'node:fs';
import path from 'node:path';

import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import {
  CW_CLAN_INVASION_RAT,
  FS_CLAN_INVASION_RAT,
} from '../clanInvasionRats';
import { PIRATES_GENERIC_RAT } from '../piratesRat';
import { FACTION_OPTIONS, getRAT } from '../ratRegistry';
import { Era } from '../ratTypes';
import {
  DC_SUCCESSION_WARS_RAT,
  LC_SUCCESSION_WARS_RAT,
} from '../successionWarsRats';

const CATALOG = path.resolve(process.cwd(), 'public/data/units/battlemechs');

interface UnitIndex {
  readonly units: readonly {
    readonly id: string;
    readonly path: string;
    readonly year: number;
  }[];
}

describe('scenario RAT units', () => {
  // The generator shows and balances with these values. The saved force shows
  // the calculated one, so a stale value here makes one force read two ways.
  // The year bars a machine from earlier eras.
  it('match the unit catalog, with its calculated Battle Value', () => {
    const readJson = (file: string): unknown =>
      JSON.parse(fs.readFileSync(path.join(CATALOG, file), 'utf8'));
    const indexed = new Map(
      (readJson('index.json') as UnitIndex).units.map((u) => [u.id, u]),
    );
    const entries = [
      ...CW_CLAN_INVASION_RAT.entries,
      ...FS_CLAN_INVASION_RAT.entries,
      ...PIRATES_GENERIC_RAT.entries,
      ...LC_SUCCESSION_WARS_RAT.entries,
      ...DC_SUCCESSION_WARS_RAT.entries,
    ];

    expect(entries).not.toHaveLength(0);
    const listed = entries.map(
      ({ sourceUnitId, bv, tonnage, introductionYear }) => ({
        sourceUnitId,
        bv,
        tonnage,
        introductionYear,
      }),
    );
    const catalog = entries.map(({ sourceUnitId }) => {
      const design = readJson(
        indexed.get(sourceUnitId)?.path ?? sourceUnitId,
      ) as {
        readonly tonnage: number;
      };
      return {
        sourceUnitId,
        bv: calculateUnitBV(design),
        tonnage: design.tonnage,
        introductionYear: indexed.get(sourceUnitId)?.year,
      };
    });
    expect(listed).toEqual(catalog);
  });
});

describe('faction options', () => {
  it('names a faction only when choosing it fields its own unit list', () => {
    expect(FACTION_OPTIONS).not.toHaveLength(0);
    for (const { value, label } of FACTION_OPTIONS) {
      expect(getRAT(value, Era.LATE_SUCCESSION_WARS)).toMatchObject({
        faction: value,
        factionName: label,
      });
    }
  });
});
