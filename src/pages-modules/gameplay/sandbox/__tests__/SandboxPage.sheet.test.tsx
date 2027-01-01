/** A map opened from the sheet, and the sheet it leads back to. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';

import { type IMadeMap, makeMap } from '@/lib/sandbox/makeMap';
import {
  forgetHeldSandboxSetup,
  readSandboxDraft,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import {
  changeSite,
  firstRecipe,
  numberedMap,
} from '@/utils/gameplay/battlefield/siteChoice';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

import SandboxPage from '../SandboxPage';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getIndex: async () => [] }),
}));
jest.mock('@/components/gameplay/UnitPicker', () => ({
  UnitPicker: () => null,
}));
jest.mock('../useStartCheck', () => ({
  useStartCheck: () => ({ checking: false }),
}));
interface IRun {
  readonly recipes: readonly IBattlefieldRecipe[];
  readonly onMap: (map: IMadeMap) => void;
}
const mockRuns: IRun[] = [];
jest.mock('@/lib/sandbox/mapBatch', () => ({
  makeMaps: (recipes: IRun['recipes'], onMap: IRun['onMap']) => {
    mockRuns.push({ recipes, onMap });
    return () => {};
  },
}));

const later = () => act(() => jest.advanceTimersByTimeAsync(1000));
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await later();
};
const sheet = () => mockRuns.at(-1)!.recipes;
const open = async (recipe: IBattlefieldRecipe) => {
  act(() => mockRuns.at(-1)!.onMap(makeMap(recipe)));
  await press(`Open Map ${recipe.seed}`);
  const { map } = readSandboxDraft()!;
  if (map.kind !== 'generated') throw new Error('a generated map was opened');
  expect(map.recipe).toEqual(recipe);
  const { radius } = map.recipe;
  return createEncounterGrid({
    radius,
    recipe: map.recipe,
    deployRow: undefined,
  }).hexes;
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  localStorage.clear();
  forgetHeldSandboxSetup();
});

it('opens the same map from the same tile of a later sheet, also a bare one', async () => {
  const levels = { woods: 'more', hills: 'usual' } as const;
  // Nothing but the woods is chosen, so some numbers are bare places.
  const chosen = changeSite({ recipe: firstRecipe({}) }, undefined, { levels });
  const sheetFrom = (first: number) =>
    Array.from(
      { length: 24 },
      (_, at) => numberedMap(chosen, first + at).recipe,
    );
  const isBare = ({ site }: IBattlefieldRecipe) => site.vegetation === 0;
  // It starts on a bare place, and there is one in its second sheet.
  const first = Array.from({ length: 200 }, (_, at) => at + 1).find(
    (seed) =>
      isBare(numberedMap(chosen, seed).recipe) &&
      sheetFrom(seed + 24).some(isBare),
  )!;
  saveSandboxSetup({
    version: 1,
    player: [],
    opponent: [],
    map: { kind: 'generated', ...numberedMap(chosen, first) },
    seed: 3,
  });
  forgetHeldSandboxSetup();
  render(<SandboxPage />);
  await later();
  await press('Many Maps');
  // Its code is loaded first.
  await screen.findByTestId('many-maps');
  await later();
  expect(sheet()).toEqual(sheetFrom(first));
  // Over the sheet, and in the bar that a phone has instead.
  fireEvent.click(screen.getAllByRole('button', { name: 'Stop' })[0]!);
  await later();
  fireEvent.click(screen.getAllByRole('button', { name: 'Next 24' })[0]!);
  await later();
  const second = sheetFrom(first + 24);
  expect(sheet()).toEqual(second);

  const bare = second.find(isBare)!;
  const hexes = await open(bare);
  await press('Many Maps');
  expect(sheet()).toEqual(second);
  // Its own choice, not that of the map opened from it.
  expect(screen.getByLabelText('Map Number')).toHaveValue(String(first));
  expect(await open(bare)).toEqual(hexes);
  // Another of its maps has the woods chosen too.
  await press('Many Maps');
  await open(second.find((recipe) => !isBare(recipe))!);
  expect(readSandboxDraft()?.map).toMatchObject({ levels });
  expect(screen.getByLabelText('Woods')).toHaveDisplayValue('More');
});
