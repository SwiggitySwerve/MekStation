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

it('refuses a gun emplacement and says why', async () => {
  expect((await refusals(unit('a', 'gunemplacements:x'))).a).toMatch(
    /Gun emplacements are for look-up only/,
  );
});

it.each(['infantry:foot-platoon-rifle', 'battlearmor:any-squad'])(
  'refuses %s and says why',
  async (unitRef) => {
    expect((await refusals(unit('a', unitRef))).a).toMatch(
      /is infantry, and hosted battles cannot use infantry or battle armor yet\./,
    );
  },
);

it('refuses a vehicle with six armor sides by its catalog name', async () => {
  const refused = await refusals(
    unit('a', 'vehicles:devastator-ii-superheavy-tank', { name: 'My Tank' }),
  );
  expect(refused.a).toMatch(/^Devastator II.* has six armor sides/);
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
