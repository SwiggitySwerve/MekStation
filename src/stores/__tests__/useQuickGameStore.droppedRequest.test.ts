import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameSide } from '@/types/gameplay';

import atlas from '../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { adaptUnits } from '../useQuickGameStore.helpers';

const UNIT_FILE = '/data/units/battlemechs/atlas.json';
const originalFetch = global.fetch;

/** Serves a one-unit catalog; `drop` says which requests the browser cuts off. */
function serveCatalog(drop: (url: string, attempt: number) => boolean) {
  const attempts = new Map<string, number>();
  global.fetch = jest.fn(async (input) => {
    const url = String(input);
    const attempt = (attempts.get(url) ?? 0) + 1;
    attempts.set(url, attempt);
    // What Chromium reports for net::ERR_NETWORK_CHANGED.
    if (drop(url, attempt)) throw new TypeError('Failed to fetch');
    const body = url.endsWith('/index.json')
      ? { units: [{ ...atlas, path: 'atlas.json' }] }
      : atlas;
    return { ok: true, status: 200, json: async () => body } as Response;
  });
  return attempts;
}

const roster = [
  {
    sourceUnitId: atlas.id,
    instanceId: 'unit-1',
    name: 'Atlas AS7-D',
    gunnery: 4,
    piloting: 5,
  },
] as unknown as Parameters<typeof adaptUnits>[0];

beforeEach(() => resetCanonicalUnitService());
afterEach(() => {
  global.fetch = originalFetch;
  resetCanonicalUnitService();
});

it.each(['/index.json', UNIT_FILE])(
  'starts the game when the browser cuts off the first request for %s',
  async (dropped) => {
    serveCatalog((url, attempt) => url.endsWith(dropped) && attempt === 1);

    await expect(adaptUnits(roster, GameSide.Player)).resolves.toMatchObject([
      { id: 'unit-1', tonnage: 100 },
    ]);
  },
);

it('does not blame the unit when its file cannot be read, and works on the next try', async () => {
  let offline = true;
  const attempts = serveCatalog((url) => offline && url.endsWith(UNIT_FILE));

  await expect(adaptUnits(roster, GameSide.Player)).rejects.toThrow(
    "Can't read the unit data (Failed to fetch). Try again.",
  );
  expect(attempts.get(UNIT_FILE)).toBe(2);

  offline = false;
  await expect(adaptUnits(roster, GameSide.Player)).resolves.toHaveLength(1);
});

it('still reports a unit the catalog does not have', async () => {
  serveCatalog(() => false);

  await expect(adaptUnit('no-such-unit')).resolves.toBeNull();
});
