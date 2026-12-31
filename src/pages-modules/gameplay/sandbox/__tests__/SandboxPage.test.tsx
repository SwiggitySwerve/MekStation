import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { readSandboxSetup, saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { TerrainPreset } from '@/types/encounter';

import SandboxPage from '../SandboxPage';

const mockPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({ push: mockPush }),
}));
let mockIndex: readonly unknown[] = [];
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getIndex: async () => mockIndex }),
}));
const entry = (id: string, chassis: string, variant: string) => ({
  id,
  chassis,
  variant,
  tonnage: 50,
});
const PAIR = [
  entry('hunchback-hbk-4g', 'Hunchback', 'HBK-4G'),
  entry('centurion-cn9-a', 'Centurion', 'CN9-A'),
];
// The picker has its own tests; here each side takes one unit at a press.
jest.mock('@/components/gameplay/UnitPicker', () => ({
  UnitPicker: ({
    side,
    title,
    maxUnits,
    sandbox,
    selectedUnits,
    onAdd,
  }: {
    side: string;
    title: string;
    maxUnits: number;
    sandbox?: boolean;
    selectedUnits: readonly { designation: string }[];
    onAdd: (unit: unknown) => void;
  }) => (
    <section
      aria-label={title}
      data-max={maxUnits}
      data-sandbox={String(sandbox)}
    >
      {selectedUnits.map((unit) => unit.designation).join(', ')}
      <button
        type="button"
        onClick={() =>
          onAdd({
            unitId: `${side}-unit`,
            designation: `${side} unit`,
            tonnage: 100,
            bv: 1000,
            pilot: null,
          })
        }
      >
        Add to {title}
      </button>
    </section>
  ),
}));

const fight = () => screen.getByRole('button', { name: 'Fight' });
const add = (title: string) =>
  fireEvent.click(screen.getByRole('button', { name: `Add to ${title}` }));
const REASON = 'Choose at least one unit for each side.';

beforeEach(() => {
  mockPush.mockReset();
  mockIndex = [];
});
afterEach(() => localStorage.clear());

it('opens on Light Woods, radius 8, for four sandbox units a side', () => {
  render(<SandboxPage />);
  expect(screen.getByRole('heading', { name: 'Sandbox' })).toBeInTheDocument();
  expect(
    screen.getByText(
      'Choose units for both sides and a map, then fight. The computer plays the enemy. Every pilot has gunnery 4 and piloting 5.',
    ),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Terrain')).toHaveValue(
    TerrainPreset.LightWoods,
  );
  expect(screen.getByLabelText('Size')).toHaveValue('8');
  for (const title of ['Your Units', 'Enemy Units']) {
    const side = screen.getByRole('region', { name: title });
    expect(side).toHaveAttribute('data-max', '4');
    expect(side).toHaveAttribute('data-sandbox', 'true');
  }
});

it('holds Fight, beside its reason, until both sides have a unit', () => {
  render(<SandboxPage />);
  expect(fight()).toBeDisabled();
  expect(screen.getByText(REASON)).toBeInTheDocument();
  add('Your Units');
  expect(fight()).toBeDisabled();
  add('Enemy Units');
  expect(fight()).toBeEnabled();
  expect(screen.queryByText(REASON)).not.toBeInTheDocument();
  expect(mockPush).not.toHaveBeenCalled();
});

it('stores the setup and goes to the battle', () => {
  render(<SandboxPage />);
  add('Your Units');
  add('Enemy Units');
  fireEvent.change(screen.getByLabelText('Size'), { target: { value: '12' } });
  fireEvent.click(fight());
  const stored = readSandboxSetup();
  expect(stored?.player.map((unit) => unit.unitId)).toEqual(['player-unit']);
  expect(stored?.opponent.map((unit) => unit.unitId)).toEqual([
    'opponent-unit',
  ]);
  expect(stored?.map).toEqual({
    kind: 'preset',
    terrain: TerrainPreset.LightWoods,
    radius: 12,
  });
  expect(mockPush).toHaveBeenCalledWith('/gameplay/games/sandbox');
});

it('gives every fight its own dice', () => {
  const random = jest.spyOn(Math, 'random').mockReturnValue(0.25);
  render(<SandboxPage />);
  add('Your Units');
  add('Enemy Units');
  fireEvent.click(fight());
  const first = readSandboxSetup()?.seed;
  random.mockReturnValue(0.75);
  fireEvent.click(fight());
  expect(readSandboxSetup()?.seed).not.toBe(first);
  random.mockRestore();
});

it('opens with the last setup', () => {
  saveSandboxSetup({
    version: 1,
    player: [
      { unitId: 'a', designation: 'Atlas', tonnage: 100, bv: 1, pilot: null },
    ],
    opponent: [
      { unitId: 'b', designation: 'Locust', tonnage: 20, bv: 1, pilot: null },
    ],
    map: {
      kind: 'preset',
      terrain: TerrainPreset.HeavyWoods,
      radius: 5,
      mapNumber: 9,
    },
    seed: 3,
  });
  render(<SandboxPage />);
  expect(
    within(screen.getByRole('region', { name: 'Your Units' })).getByText(
      /Atlas/,
    ),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Terrain')).toHaveValue(
    TerrainPreset.HeavyWoods,
  );
  expect(screen.getByLabelText('Size')).toHaveValue('5');
  fireEvent.click(fight());
  expect(readSandboxSetup()?.map).toMatchObject({ mapNumber: 9 });
});

const sideOf = (title: string) => screen.getByRole('region', { name: title });

it('starts a first visit with a Hunchback against a Centurion', async () => {
  mockIndex = PAIR;
  render(<SandboxPage />);
  expect(await screen.findByText('Hunchback HBK-4G')).toBeInTheDocument();
  expect(sideOf('Enemy Units')).toHaveTextContent('Centurion CN9-A');
  expect(fight()).toBeEnabled();
});

it('starts empty when one of the two is not in the unit index', async () => {
  mockIndex = PAIR.slice(0, 1);
  render(<SandboxPage />);
  await act(async () => {});
  expect(sideOf('Your Units')).not.toHaveTextContent('Hunchback');
  expect(fight()).toBeDisabled();
});

it('draws a new map from the row of Terrain and Size, not for open ground', () => {
  jest.spyOn(Math, 'random').mockReturnValue(0.5);
  render(<SandboxPage />);
  add('Your Units');
  add('Enemy Units');
  const again = screen.getByRole('button', { name: 'New Map' });
  expect(again.parentElement).toContainElement(screen.getByLabelText('Size'));
  fireEvent.click(again);
  fireEvent.click(fight());
  expect(readSandboxSetup()?.map).toMatchObject({ mapNumber: 500000 });
  fireEvent.change(screen.getByLabelText('Terrain'), {
    target: { value: TerrainPreset.Clear },
  });
  expect(screen.queryByRole('button', { name: 'New Map' })).toBeNull();
  jest.restoreAllMocks();
});
