/**
 * The stock 'Mech a computer seat draws is about as strong as the units it is
 * measured by, also when those are saved designs.
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { makeTempFolder } from '@/test-utils/tempFolders';
import { formatUnitReference } from '@/types/unit/UnitIndex';
import { logger } from '@/utils/logger';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { launchedUnits } from '../lobby/sealedPicks';

/** Stands in for the stored Battle Values: 25 for each ton. */
const PER_TON = 25;

let folder: string;
let design: string;
let onlyCandidate: string | undefined;

beforeEach(() => {
  folder = makeTempFolder('drawn-computer-unit-');
  resetSQLiteService();
  resetUnitRepository();
  getSQLiteService({ path: path.join(folder, 'library.db') }).initialize();
  onlyCandidate = undefined;
  const catalog = getNodeCanonicalUnitService();
  jest.spyOn(catalog, 'getIndexWithBV').mockImplementation(async (options) =>
    (await catalog.getIndex(options))
      .filter((entry) => !onlyCandidate || entry.id === onlyCandidate)
      .map((entry) => ({
        ...entry,
        bv: entry.tonnage * PER_TON,
      })),
  );
  const saved = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'Workshop',
    data: { ...atlas, variant: 'Workshop' },
  });
  if (!saved.success || !saved.data) throw new Error('not saved');
  design = saved.data.id;
});

afterEach(async () => {
  jest.restoreAllMocks();
  resetUnitRepository();
  resetSQLiteService();
  await rm(folder, { recursive: true, force: true });
});

/** The tonnage of the 'Mech drawn against a player who chose `unitRef`. */
async function drawnAgainst(unitRef: string): Promise<number | undefined> {
  const seat = { seatNumber: 1, ready: true };
  const meta: IMatchMeta = {
    matchId: 'm',
    hostPlayerId: 'p1',
    playerIds: ['p1'],
    sideAssignments: [{ playerId: 'p1', side: 'player' }],
    status: 'lobby',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    config: { mapRadius: 8, turnLimit: 20, fogOfWar: true },
    layout: '1v1',
    seats: [
      {
        ...seat,
        slotId: 'alpha-1',
        side: 'Alpha',
        kind: 'human',
        occupant: { playerId: 'p1', displayName: 'Hana' },
      },
      {
        ...seat,
        slotId: 'bravo-1',
        side: 'Bravo',
        kind: 'ai',
        occupant: null,
      },
    ],
    sealedPicks: [{ playerId: 'p1', unit: { unitRef } }],
  };
  const [, drawn] = await launchedUnits(meta);
  return (await getNodeCanonicalUnitService().getById(drawn.unitRef))?.tonnage;
}

it.each(['bare', 'with its family'])(
  "measures by a saved design's Battle Value, its id %s",
  async (form) => {
    const unitRef =
      form === 'bare' ? design : formatUnitReference(design, 'battlemechs');
    // An Atlas AS7-D is worth 1,897, and 75 tons stand for 1,875. More than one
    // draw, because a lucky one could be right without measuring.
    const drawn = [];
    for (let i = 0; i < 5; i += 1) drawn.push(await drawnAgainst(unitRef));
    expect(drawn).toEqual([75, 75, 75, 75, 75]);
  },
);

it.each(['griffin-grf-1n', 'crosscut-ed-x4-loggermech'])(
  'draws %s silently when the saved design has no Battle Value',
  async (unitRef) => {
    // Make the fallback deterministic. The Crosscut has an unlisted weapon.
    onlyCandidate = unitRef;
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    getSQLiteService()
      .getDatabase()
      .prepare('UPDATE custom_units SET tonnage = -1 WHERE id = ?')
      .run(design);

    await expect(drawnAgainst(design)).resolves.toBeGreaterThan(0);
    expect(warn).not.toHaveBeenCalled();
  },
);
