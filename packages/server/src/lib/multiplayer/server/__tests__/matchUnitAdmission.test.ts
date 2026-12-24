import type {
  IMatchMeta,
  IMatchUnitBootstrapEntry,
} from '@/lib/multiplayer/server/IMatchStore';

import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';

import { admitMatchUnits, MatchUnitsRefusedError } from '../matchUnitAdmission';
import { buildMatchHostBootstrapFromMeta } from '../matchUnitBootstrap';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

const unit = (
  unitId: string,
  unitRef: string,
  more: Partial<IMatchUnitBootstrapEntry> = {},
): IMatchUnitBootstrapEntry => ({ unitId, unitRef, side: 'player', ...more });

/** What the player reads at each refused seat. */
async function refusals(
  ...units: IMatchUnitBootstrapEntry[]
): Promise<Record<string, string>> {
  try {
    await admitMatchUnits(units);
  } catch (error) {
    if (!(error instanceof MatchUnitsRefusedError)) throw error;
    return Object.fromEntries(
      error.units.map((refused) => [refused.unitId, refused.error]),
    );
  }
  return {};
}

it("takes any 'Mech of the catalog and names it from there", async () => {
  const units = await admitMatchUnits([
    unit('a', 'griffin-grf-1n', { name: 'Atlas AS7-D' }),
    unit('b', 'griffin-grf-1n'),
    unit('c', 'wolverine-wvr-6r'),
    unit('d', 'griffin-grf-1n', { side: 'opponent', gunnery: 3 }),
  ]);
  expect(units.map(({ name }) => name)).toEqual([
    'Griffin GRF-1N 1',
    'Griffin GRF-1N 2',
    'Wolverine WVR-6R',
    'Griffin GRF-1N',
  ]);
  expect(units[3]).toMatchObject({ unitId: 'd', gunnery: 3 });
});

it('refuses each unit that cannot be found, at its own seat', async () => {
  expect(
    await refusals(
      unit('a', 'no-such-mech', { name: 'Atlas AS7-D' }),
      unit('b', 'griffin-grf-1n'),
      unit('c', 'custom-gone'),
    ),
  ).toEqual({
    a: 'This unit is not in the catalog. Choose another one.',
    c: 'This unit cannot be used in a hosted battle yet. Choose another one.',
  });
});

it.each(['gunemplacements:x', 'buildings:x', 'handheld:x'])(
  'refuses %s, which is for look-up only, and says why',
  async (unitRef) => {
    expect((await refusals(unit('a', unitRef))).a).toMatch(
      /are for look-up only/,
    );
  },
);

it.each([
  'infantry:foot-platoon-rifle',
  'vehicles:devastator-ii-superheavy-tank',
  'battlearmor:elemental-battle-armor-fire-[flamer]sqd5',
])('takes %s', async (unitRef) => {
  expect(await refusals(unit('a', unitRef))).toEqual({});
});

it('refuses a platoon whose gear cannot stand the temperature', async () => {
  const units = [
    unit('a', 'infantry:foot-platoon-rifle'),
    unit('b', 'infantry:foot-platoon-laser-heavy-xct'),
    unit('c', 'griffin-grf-1n'),
  ];

  await expect(admitMatchUnits(units, 'extreme_heat')).rejects.toMatchObject({
    units: [
      { unitId: 'a', error: expect.stringMatching(/cannot fight in extreme/) },
    ],
  });
  await expect(admitMatchUnits(units, 'normal')).resolves.toHaveLength(3);
});

it('refuses a capital ship', async () => {
  expect((await refusals(unit('a', 'capital:any'))).a).toMatch(
    /^This unit cannot be used in a hosted battle yet/,
  );
});

/** Launches with the catalog the running server reads. */
async function launch(meta: IMatchMeta) {
  const realFetch = global.fetch;
  global.fetch = publicCatalogFetch();
  resetCanonicalUnitService();
  try {
    return await buildMatchHostBootstrapFromMeta(meta);
  } finally {
    global.fetch = realFetch;
    resetCanonicalUnitService();
  }
}

it('starts a lobby stored before names came from the catalog as it was', async () => {
  const meta = {
    matchId: 'stored-lobby',
    config: { mapRadius: 8, turnLimit: 20 },
    unitBootstrap: [
      unit('player-1', 'atlas-as7-d', { name: 'Atlas AS7-D 1', gunnery: 3 }),
      // Never checked at its creation, and stored without a name.
      unit('opponent-1', 'warhammer-whm-6r', { side: 'opponent' }),
    ],
  } as unknown as IMatchMeta;
  const { gameUnits } = await launch(meta);
  expect(gameUnits).toEqual([
    expect.objectContaining({ id: 'player-1', name: 'Atlas AS7-D 1' }),
    expect.objectContaining({ id: 'opponent-1', unitRef: 'warhammer-whm-6r' }),
  ]);
});
