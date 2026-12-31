import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { readSandboxSetup, saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { TerrainPreset } from '@/types/encounter';

import SandboxPage from '../SandboxPage';

const mockPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({ push: mockPush }),
}));
// The picker has its own tests; here each side takes one unit at a press.
jest.mock('@/components/gameplay/UnitPicker', () => ({
  UnitPicker: ({
    side,
    title,
    maxUnits,
    needsPilots,
    selectedUnits,
    onAdd,
  }: {
    side: string;
    title: string;
    maxUnits: number;
    needsPilots?: boolean;
    selectedUnits: readonly { designation: string }[];
    onAdd: (unit: unknown) => void;
  }) => (
    <section
      aria-label={title}
      data-max={maxUnits}
      data-needs-pilots={String(needsPilots)}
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

beforeEach(() => mockPush.mockReset());
afterEach(() => localStorage.clear());

it('opens empty on Light Woods, radius 8, for four units a side without pilots', () => {
  render(<SandboxPage />);
  expect(screen.getByRole('heading', { name: 'Sandbox' })).toBeInTheDocument();
  expect(
    screen.getByText('Every pilot has gunnery 4 and piloting 5.'),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Terrain')).toHaveValue(
    TerrainPreset.LightWoods,
  );
  expect(screen.getByLabelText('Size')).toHaveValue('8');
  for (const title of ['Your Units', 'Enemy Units']) {
    const side = screen.getByRole('region', { name: title });
    expect(side).toHaveAttribute('data-max', '4');
    expect(side).toHaveAttribute('data-needs-pilots', 'false');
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
