/**
 * The sandbox setup says which unit has no place to start, with the real
 * battle the page would open: only the unit catalog and the picker are stood
 * in for.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import {
  forgetHeldSandboxSetup,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { TerrainPreset } from '@/types/encounter';
import { logger } from '@/utils/logger';

import SandboxPage from '../SandboxPage';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: async () => null },
}));
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getIndex: async () => [],
    getById: async (id: string) => {
      const data = [
        require('../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json'),
        require('../../../../../public/data/units/vehicles/Neptune Submarine.json'),
        require('../../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json'),
      ].find((unit) => unit.id === id);
      return data ? { ...data, variant: data.model } : null;
    },
  }),
}));
jest.mock(
  '@/pages-modules/gameplay/forces/detail/ForceDetailPage.helpers',
  () => ({ fetchBattleValues: async () => ({}) }),
);
jest.mock('@/components/gameplay/UnitPicker', () => ({
  UnitPicker: ({
    title,
    selectedUnits,
    onRemove,
  }: {
    title: string;
    selectedUnits: readonly { unitId: string; designation: string }[];
    onRemove: (unitId: string) => void;
  }) => (
    <section aria-label={title}>
      {selectedUnits.map((unit) => (
        <button
          key={unit.unitId}
          type="button"
          onClick={() => onRemove(unit.unitId)}
        >
          Remove {unit.designation}
        </button>
      ))}
    </section>
  ),
}));
const mockGenerate = jest.fn();
jest.mock('@/utils/gameplay/battlefield/generate', () => {
  const real = jest.requireActual<
    typeof import('@/utils/gameplay/battlefield/generate')
  >('@/utils/gameplay/battlefield/generate');
  return {
    ...real,
    battlefieldOf: (...args: Parameters<typeof real.battlefieldOf>) =>
      mockGenerate(...args) ?? real.battlefieldOf(...args),
  };
});

const pick = (unitId: string, designation: string) => ({
  unitId,
  designation,
  tonnage: 50,
  bv: 1,
  pilot: null,
});
const atlas = pick('atlas-as7-d', 'Atlas AS7-D');
const neptune = pick('neptune-submarine', 'Neptune');
const locust = pick('locust-lct-1v', 'Locust LCT-1V');
const openWith = (...player: (typeof atlas)[]) => {
  saveSandboxSetup({
    version: 1,
    player,
    opponent: [atlas],
    map: { kind: 'preset', terrain: TerrainPreset.Clear, radius: 8 },
    seed: 3,
  });
  return render(<SandboxPage />);
};
const fight = () => screen.getByRole('button', { name: 'Fight' });
const REASON =
  'Neptune needs water, and your side of this map has none free. Choose another map or unit.';

afterEach(() => {
  localStorage.clear();
  forgetHeldSandboxSetup();
  mockGenerate.mockReset();
});

it('holds Fight and says why while a submarine has no water', async () => {
  openWith(atlas, neptune);
  // Nobody can fight before the answer.
  expect(fight()).toBeDisabled();
  expect(fight()).toHaveAccessibleDescription('Checking start places');

  expect(await screen.findByText(REASON)).toBeVisible();
  expect(fight()).toBeDisabled();
  expect(fight()).toHaveAccessibleDescription(REASON);

  fireEvent.click(screen.getByRole('button', { name: 'Remove Neptune' }));
  // The answer for the old units says nothing about these.
  expect(fight()).toHaveAccessibleDescription('Checking start places');
  await screen.findByRole('button', { name: 'Fight', description: '' });
  expect(fight()).toBeEnabled();
  expect(screen.queryByText(REASON)).toBeNull();
});

it('lets units with a place to start fight', async () => {
  openWith(atlas);
  await screen.findByRole('button', { name: 'Fight', description: '' });
  expect(fight()).toBeEnabled();
});

it('leaves a unit that cannot be loaded for the battle to report', async () => {
  openWith(pick('no-such-unit', 'Ghost'));
  await screen.findByRole('button', { name: 'Fight', description: '' });
  expect(fight()).toBeEnabled();
});

it('shows a failed map, not waiting, when making a map throws', async () => {
  const error = jest.spyOn(logger, 'error').mockImplementation(() => {});
  const fault = new Error('generator broke');
  mockGenerate.mockImplementation(() => {
    throw fault;
  });
  openWith(atlas);
  fireEvent.click(screen.getByRole('tab', { name: 'Generated Maps' }));

  expect(await screen.findByText('Not Playable')).toBeVisible();
  expect(fight()).toHaveAccessibleDescription('This map cannot be fought on.');
  expect(error).toHaveBeenCalledWith(expect.any(String), fault);
});

it('tells of the opening for the units chosen, on the same map', async () => {
  openWith(atlas, locust);
  fireEvent.click(screen.getByRole('tab', { name: 'Generated Maps' }));
  const pairs = (of: number) =>
    // Drawing a map and checking the starts takes long on a busy machine.
    screen.findByText(
      new RegExp(`of ${of} pairs? of units|^No unit sees`),
      undefined,
      { timeout: 4000 },
    );
  expect(await pairs(2)).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: 'Remove Locust LCT-1V' }));
  // Nothing about the old units while the new ones are checked.
  expect(screen.queryByText(/pairs? of units|^No unit sees/)).toBeNull();
  expect(await pairs(1)).toBeVisible();
  expect(screen.queryByText(/Drawing Map/)).toBeNull();
});
