import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { forgetHeldSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import {
  readSandboxDraft,
  readSandboxSetup,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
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
const mockValues = jest.fn();
jest.mock(
  '@/pages-modules/gameplay/forces/detail/ForceDetailPage.helpers',
  () => ({ fetchBattleValues: () => mockValues() }),
);
// The picker has its own tests; here each side takes one unit at a press.
jest.mock('@/components/gameplay/UnitPicker', () => ({
  UnitPicker: ({
    side,
    title,
    maxUnits,
    sandbox,
    selectedUnits,
    onAdd,
    onRemove,
    onReplace,
    battleValues,
  }: {
    side: string;
    title: string;
    maxUnits: number;
    sandbox?: boolean;
    selectedUnits: readonly { designation: string }[];
    onAdd: (unit: unknown) => void;
    onRemove: (unitId: string) => void;
    onReplace: (unitId: string, unit: unknown) => void;
    battleValues?: Record<string, number>;
  }) => (
    <section
      aria-label={title}
      data-max={maxUnits}
      data-sandbox={String(sandbox)}
    >
      {selectedUnits.map((unit) => unit.designation).join(', ')}
      <output>{JSON.stringify(battleValues)}</output>
      <button
        type="button"
        onClick={() =>
          onReplace('a', {
            unitId: 'new',
            designation: 'Newcomer',
            tonnage: 35,
            bv: 0,
            pilot: null,
          })
        }
      >
        Replace first of {title}
      </button>
      <button type="button" onClick={() => onRemove(`${side}-unit`)}>
        Remove from {title}
      </button>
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
  mockValues.mockReset().mockResolvedValue({});
});
afterEach(() => {
  localStorage.clear();
  forgetHeldSandboxSetup();
});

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

const remove = (title: string) =>
  fireEvent.click(screen.getByRole('button', { name: `Remove from ${title}` }));

it('removes the unit of the side that was asked', () => {
  render(<SandboxPage />);
  add('Your Units');
  add('Enemy Units');
  remove('Enemy Units');
  expect(sideOf('Enemy Units')).not.toHaveTextContent('opponent unit');
  expect(sideOf('Your Units')).toHaveTextContent('player unit');
});

it('fights on the chosen terrain', () => {
  render(<SandboxPage />);
  add('Your Units');
  add('Enemy Units');
  fireEvent.change(screen.getByLabelText('Terrain'), {
    target: { value: TerrainPreset.Urban },
  });
  fireEvent.click(fight());
  expect(readSandboxSetup()?.map).toMatchObject({
    terrain: TerrainPreset.Urban,
  });
});

it('keeps what was chosen over a reload, without Fight', () => {
  const first = render(<SandboxPage />);
  add('Your Units');
  fireEvent.change(screen.getByLabelText('Size'), { target: { value: '12' } });
  first.unmount();
  forgetHeldSandboxSetup();
  render(<SandboxPage />);
  expect(sideOf('Your Units')).toHaveTextContent('player unit');
  expect(sideOf('Enemy Units')).not.toHaveTextContent('opponent unit');
  expect(screen.getByLabelText('Size')).toHaveValue('12');
  expect(mockPush).not.toHaveBeenCalled();
});

it('keeps an emptied side empty, not the first pair again', async () => {
  mockIndex = PAIR;
  const first = render(<SandboxPage />);
  await screen.findByText(/Hunchback HBK-4G/);
  add('Your Units');
  remove('Your Units');
  const left = sideOf('Your Units').textContent;
  first.unmount();
  forgetHeldSandboxSetup();
  render(<SandboxPage />);
  await act(async () => {});
  expect(sideOf('Your Units').textContent).toBe(left);
  expect(sideOf('Enemy Units')).toHaveTextContent('Centurion CN9-A');
});

it('hands each side the Battle Values, and none without an answer', async () => {
  mockValues.mockResolvedValue({ 'atlas-as7-d': 1897 });
  const first = render(<SandboxPage />);
  await act(async () => {});
  expect(sideOf('Your Units')).toHaveTextContent('{"atlas-as7-d":1897}');
  expect(sideOf('Enemy Units')).toHaveTextContent('{"atlas-as7-d":1897}');
  first.unmount();
  mockValues.mockRejectedValue(new Error('no answer'));
  render(<SandboxPage />);
  await act(async () => {});
  expect(sideOf('Your Units')).not.toHaveTextContent('atlas');
});

it('stores nothing on a visit that chooses nothing', async () => {
  render(<SandboxPage />);
  await act(async () => {});
  expect(localStorage).toHaveLength(0);
});

const generated = () =>
  fireEvent.click(screen.getByRole('tab', { name: 'Generated Maps' }));
const drawn = () => act(() => jest.advanceTimersByTimeAsync(1000));
const storedMap = () => readSandboxDraft()?.map;

describe('generated maps', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockIndex = PAIR;
  });
  afterEach(() => jest.useRealTimers());

  it('opens on map number 1 and holds Fight until it is drawn', async () => {
    render(<SandboxPage />);
    await drawn();
    generated();
    expect(screen.getByLabelText('Map Number')).toHaveValue('1');
    expect(screen.queryByLabelText('Terrain')).toBeNull();
    expect(fight()).toBeDisabled();
    expect(fight()).toHaveAccessibleDescription('Waiting for the map');
    await drawn();
    expect(fight()).toBeEnabled();
    expect(screen.getByRole('img', { name: 'Map preview' })).toBeVisible();
    expect(screen.getByTestId('map-checks')).toHaveTextContent('Playable');
  });

  it('fights on the recipe shown, and keeps it over a reload', async () => {
    const first = render(<SandboxPage />);
    await drawn();
    generated();
    fireEvent.change(screen.getByLabelText('Size'), {
      target: { value: '12' },
    });
    await drawn();
    fireEvent.click(fight());
    expect(storedMap()).toMatchObject({
      kind: 'generated',
      recipe: { seed: 1, radius: 12 },
    });
    expect(mockPush).toHaveBeenCalledWith('/gameplay/games/sandbox');
    first.unmount();
    forgetHeldSandboxSetup();
    render(<SandboxPage />);
    await drawn();
    expect(screen.getByLabelText('Size')).toHaveValue('12');
    expect(screen.getByRole('tab', { name: 'Generated Maps' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('keeps the preset map for when it is chosen again', async () => {
    render(<SandboxPage />);
    await drawn();
    fireEvent.change(screen.getByLabelText('Size'), {
      target: { value: '12' },
    });
    generated();
    await drawn();
    fireEvent.click(screen.getByRole('tab', { name: 'Preset Maps' }));
    expect(screen.getByLabelText('Size')).toHaveValue('12');
    expect(storedMap()).toMatchObject({ kind: 'preset', radius: 12 });
  });

  it('draws once after the map number has been typed', async () => {
    render(<SandboxPage />);
    await drawn();
    generated();
    await drawn();
    const size = () => screen.getByTestId('map-size').textContent;
    const before = size();
    for (const value of ['1', '12', '123'])
      fireEvent.change(screen.getByLabelText('Map Number'), {
        target: { value },
      });
    expect(screen.getByLabelText('Map Number')).toHaveValue('123');
    await act(() => jest.advanceTimersByTimeAsync(100));
    expect(fight()).toBeDisabled();
    expect(size()).toBe(before);
    await drawn();
    expect(fight()).toBeEnabled();
  });
});

it('keeps the automatic resets of the last setup, on a change and on Fight', () => {
  const resets = {
    unitLost: 'restart',
    eachTurn: { damage: true, heat: false, ammo: false },
  } as const;
  const pick = {
    unitId: 'x',
    designation: 'X',
    tonnage: 1,
    bv: 1,
    pilot: null,
  };
  saveSandboxSetup({
    version: 1,
    player: [pick],
    opponent: [pick],
    map: { kind: 'preset', terrain: TerrainPreset.LightWoods, radius: 8 },
    seed: 5,
    resets,
  });
  render(<SandboxPage />);
  add('Your Units');
  expect(readSandboxSetup()?.resets).toEqual(resets);
  fireEvent.click(fight());
  expect(readSandboxSetup()?.resets).toEqual(resets);
});

const stored = (bv: number) =>
  saveSandboxSetup({
    version: 1,
    player: [
      { unitId: 'a', designation: 'Atlas', tonnage: 100, bv, pilot: null },
      { unitId: 'c', designation: 'Cicada', tonnage: 40, bv: 41, pilot: null },
    ],
    opponent: [
      { unitId: 'b', designation: 'Locust', tonnage: 20, bv: 945, pilot: null },
    ],
    map: { kind: 'preset', terrain: TerrainPreset.Clear, radius: 5 },
    seed: 3,
  });

it('puts the replacement where the replaced unit stood', () => {
  stored(1000);
  render(<SandboxPage />);
  fireEvent.click(
    screen.getByRole('button', { name: 'Replace first of Your Units' }),
  );
  expect(sideOf('Your Units')).toHaveTextContent('Newcomer, Cicada');
  fireEvent.click(fight());
  expect(readSandboxSetup()?.player.map((unit) => unit.unitId)).toEqual([
    'new',
    'c',
  ]);
});

const values = () => screen.queryByTestId('sandbox-battle-values');

it('sets the two Battle Values against each other beside Fight', () => {
  stored(1000);
  render(<SandboxPage />);
  expect(values()).toHaveTextContent('Battle Value 1,041 against 945');
});

it('says nothing there while a value is missing', () => {
  stored(0);
  render(<SandboxPage />);
  expect(values()).toBeNull();
  expect(screen.queryByText(REASON)).toBeNull();
});

it('says the reason there instead while a side is empty', () => {
  render(<SandboxPage />);
  add('Your Units');
  expect(values()).toBeNull();
  expect(screen.getByText(REASON)).toBeInTheDocument();
});

it('keeps a unit chosen while the unit index was loading', async () => {
  mockIndex = PAIR;
  render(<SandboxPage />);
  add('Your Units');
  await act(async () => {});
  expect(sideOf('Your Units')).toHaveTextContent('player unit');
  expect(sideOf('Your Units')).not.toHaveTextContent('Hunchback');
});

/** Opens a stored setup, changes it once and opens the page again. */
const revisit = (change: () => void) => {
  stored(1000);
  const first = render(<SandboxPage />);
  change();
  first.unmount();
  forgetHeldSandboxSetup();
  render(<SandboxPage />);
};

it('keeps a map change made alone on a later visit', () => {
  revisit(() =>
    fireEvent.change(screen.getByLabelText('Size'), {
      target: { value: '12' },
    }),
  );
  expect(screen.getByLabelText('Size')).toHaveValue('12');
});

it('keeps a removal made alone on a later visit', () => {
  stored(1000);
  const first = render(<SandboxPage />);
  // The mock removes the unit of this id.
  saveSandboxSetup({
    ...readSandboxSetup()!,
    opponent: [
      { ...readSandboxSetup()!.opponent[0]!, unitId: 'opponent-unit' },
    ],
  });
  first.unmount();
  const second = render(<SandboxPage />);
  remove('Enemy Units');
  second.unmount();
  forgetHeldSandboxSetup();
  render(<SandboxPage />);
  expect(sideOf('Enemy Units')).not.toHaveTextContent('Locust');
});

it('keeps a replacement made alone on a later visit', () => {
  revisit(() =>
    fireEvent.click(
      screen.getByRole('button', { name: 'Replace first of Your Units' }),
    ),
  );
  expect(sideOf('Your Units')).toHaveTextContent('Newcomer');
});
