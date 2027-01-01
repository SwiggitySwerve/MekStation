/**
 * One map of a sheet with the check of its start: the same figures that One
 * Map reads from the battle it would open.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IGameCreatedPayload } from '@/types/gameplay';

import { createSandboxBattle } from '@/engine/sandboxBattle';
import { installCatalogJsonReader } from '@/services/units/CanonicalUnitService';
import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { openingFigures } from '@/utils/gameplay/battlefield/opening';

import { loadSheetForce, makeSheetMap } from '../sheetMap';

installCatalogJsonReader(async (sitePath) =>
  JSON.parse(readFileSync(join(process.cwd(), 'public', sitePath), 'utf8')),
);

const site = trialSite('hills', 'none', { woods: 'usual', hills: 'more' });
const recipe = (seed: number) => ({
  site,
  seed,
  radius: 8 as const,
  generatorVersion: GENERATOR_VERSION,
});
const unit = (unitId: string) => ({
  unitId,
  designation: unitId,
  tonnage: 50,
  bv: 1,
  pilot: null,
});
const forces = {
  player: [unit('hunchback-hbk-4g')],
  opponent: [unit('centurion-cn9-a')],
};

it('reads of each map what the battle opened on it would', async () => {
  const force = await loadSheetForce(forces);
  for (const seed of [1, 2, 3]) {
    const made = makeSheetMap(recipe(seed), force);
    if (!made.result.ok) throw new Error(`map ${seed} must be playable`);
    const battle = await createSandboxBattle({
      ...forces,
      version: 1,
      seed: 1,
      map: { kind: 'generated', recipe: made.result.battlefield.recipe },
    });
    const payload = battle.getSession().events[0]!
      .payload as IGameCreatedPayload;
    expect(made.opening).toEqual(openingFigures(payload));
    expect(made.opening?.pairs).toBe(1);
  }
});

it('reads nothing without the units of both sides', async () => {
  expect(makeSheetMap(recipe(1)).opening).toBeUndefined();
});

it('gives no force for a unit that cannot be loaded', async () => {
  const force = await loadSheetForce({
    ...forces,
    opponent: [unit('no-such-unit')],
  });
  expect(force).toBeUndefined();
});
