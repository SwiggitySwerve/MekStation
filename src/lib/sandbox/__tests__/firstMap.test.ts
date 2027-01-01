/** The first map a player sees is the lowest number without a warning. */
import type { IGameCreatedPayload } from '@/types/gameplay';

import { createSandboxBattle } from '@/engine/sandboxBattle';
import { generateBattlefield } from '@/utils/gameplay/battlefield/generate';
import {
  OPENING_HEIGHT_LIMIT,
  openingFigures,
} from '@/utils/gameplay/battlefield/opening';
import { numberedMap } from '@/utils/gameplay/battlefield/siteChoice';

import { FIRST_RECIPE } from '../sandboxSetup';

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: async () => null },
}));
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async (id: string) => {
      const data = [
        require('../../../../public/data/units/battlemechs/2-star-league/standard/Hunchback HBK-4G.json'),
        require('../../../../public/data/units/battlemechs/3-succession-wars/standard/Centurion CN9-A.json'),
      ].find((unit) => unit.id === id);
      return data ? { ...data, variant: data.model } : null;
    },
  }),
}));

const pick = (unitId: string) => ({
  unitId,
  designation: unitId,
  tonnage: 50,
  bv: 1000,
  pilot: null,
});

/** Whether the report of the two first units says anything against a map. */
async function warnsOf(seed: number): Promise<boolean> {
  const { recipe } = numberedMap({ recipe: FIRST_RECIPE }, seed);
  const made = generateBattlefield(recipe);
  if (!made.ok) return true;
  const { warnings, uneven, settlementDropped } = made.battlefield;
  const battle = await createSandboxBattle({
    version: 1,
    player: [pick('hunchback-hbk-4g')],
    opponent: [pick('centurion-cn9-a')],
    map: { kind: 'generated', recipe },
    seed: 1,
  });
  const figures = openingFigures(
    battle.getSession().events[0]!.payload as IGameCreatedPayload,
  );
  return (
    warnings.length > 0 ||
    uneven ||
    settlementDropped ||
    figures!.heightGap > OPENING_HEIGHT_LIMIT
  );
}

it('is the lowest number without a warning for the two first units', async () => {
  const numbers = Array.from({ length: FIRST_RECIPE.seed }, (_, at) => at + 1);
  const warned = [];
  for (const number of numbers) if (await warnsOf(number)) warned.push(number);
  expect(warned).toEqual(numbers.slice(0, -1));
});
