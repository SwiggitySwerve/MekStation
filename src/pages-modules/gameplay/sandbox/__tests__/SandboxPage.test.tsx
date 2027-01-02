import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';

import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';

import { SandboxResets } from '@/components/gameplay/sandbox/SandboxResets';
import { countMapMarks } from '@/lib/sandbox/mapMarks';
import { forgetHeldSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import {
  readSandboxDraft,
  readSandboxSetup,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { loadStarMap } from '@/lib/starmap/starMap';
import { TerrainPreset } from '@/types/encounter';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';

import SandboxPage from '../SandboxPage';

const mockPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({ push: mockPush }),
}));
let mockIndex: readonly unknown[] = [];
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    // As the real one: 'Mechs, unless another family is asked for.
    getIndex: async ({ family = 'battlemechs' } = {}) =>
      (mockIndex as { family?: string }[]).filter(
        (unit) => (unit.family ?? 'battlemechs') === family,
      ),
  }),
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
    copies,
    recent,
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
    copies?: boolean;
    recent?: readonly string[];
  }) => (
    <section
      aria-label={title}
      data-max={maxUnits}
      data-sandbox={String(sandbox)}
      data-copies={String(copies)}
      data-recent={recent?.join(' ')}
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

// The start check builds a real battle and has its own tests
// (`SandboxPage.starts.test.tsx`); the units here are stand-ins.
jest.mock('../useStartCheck', () => ({
  useStartCheck: () => ({ checking: false }),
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

  it('opens on the first map and holds Fight until it is drawn', async () => {
    render(<SandboxPage />);
    await drawn();
    generated();
    expect(screen.getByLabelText('Map Number')).toHaveValue('2');
    expect(screen.queryByLabelText('Terrain')).toBeNull();
    expect(fight()).toBeDisabled();
    expect(fight()).toHaveAccessibleDescription('Waiting for the map');
    await drawn();
    expect(fight()).toBeEnabled();
    expect(screen.getByRole('img', { name: 'Map preview' })).toBeVisible();
    expect(screen.getByTestId('map-checks')).toHaveTextContent('Playable');
  });

  it('offers computer battles under the report, off while Fight is off', async () => {
    mockIndex = [];
    render(<SandboxPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Generated Maps' }));
    const test = await screen.findByRole(
      'button',
      { name: 'Test With Computer Battles' },
      { timeout: 8000 },
    );
    expect(test).toBeDisabled();
    expect(test).toHaveAccessibleDescription(REASON);
    add('Your Units');
    add('Enemy Units');
    expect(test).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Many Maps' }));
    expect(
      screen.queryByRole('button', { name: 'Test With Computer Battles' }),
    ).toBeNull();
  }, 20_000);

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
      recipe: { seed: 2, radius: 12 },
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

  it('keeps the planet, the woods chosen and the map over a reload', async () => {
    await loadStarMap();
    const first = render(<SandboxPage />);
    await drawn();
    generated();
    const planet = () => screen.getByRole('combobox', { name: 'Planet' });
    fireEvent.focus(planet());
    await drawn();
    fireEvent.change(planet(), { target: { value: 'Tharkad' } });
    // The planet's own list: the battle count is a list of options too.
    fireEvent.click(
      within(screen.getByRole('listbox')).getAllByRole('option')[0]!,
    );
    await drawn();
    fireEvent.change(screen.getByLabelText('Woods'), {
      target: { value: 'more' },
    });
    await drawn();
    const place = { system: 'tharkad', date: '3025-01-01' };
    const levels = { woods: 'more', hills: 'usual' };
    const kept = storedMap();
    expect(kept).toMatchObject({ kind: 'generated', place, levels });
    first.unmount();
    forgetHeldSandboxSetup();
    render(<SandboxPage />);
    await drawn();
    expect(planet()).toHaveValue('Tharkad');
    expect(screen.getByLabelText('Date')).toHaveValue('3025-01-01');
    fireEvent.change(screen.getByLabelText('Size'), {
      target: { value: '12' },
    });
    await drawn();
    expect(storedMap()).toMatchObject({ place, levels });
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

  const press = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name }));
  const numberField = () => screen.getByLabelText('Map Number');
  const pressed = (name: string) =>
    screen.getByRole('button', { name }).getAttribute('aria-pressed');
  const nextSwitch = () =>
    screen.getByRole('switch', { name: 'Next Map After Rating' });
  const openGenerated = async () => {
    render(<SandboxPage />);
    await drawn();
    generated();
    await drawn();
  };
  const randomNumbers = () => {
    let at = 0;
    return jest
      .spyOn(Math, 'random')
      .mockImplementation(() => [0.1, 0.2, 0.3, 0.4][at++ % 4]!);
  };

  it('goes back through the maps of this visit', async () => {
    const random = randomNumbers();
    await openGenerated();
    expect(screen.queryByRole('button', { name: 'Previous Map' })).toBeNull();
    press('New Map');
    await drawn();
    const second = (numberField() as HTMLInputElement).value;
    press('New Map');
    await drawn();
    press('Previous Map');
    await drawn();
    expect(numberField()).toHaveValue(second);
    press('Previous Map');
    await drawn();
    expect(numberField()).toHaveValue('2');
    expect(screen.queryByRole('button', { name: 'Previous Map' })).toBeNull();
    random.mockRestore();
  });

  it('stays on a rated map while the switch is off', async () => {
    await openGenerated();
    expect(nextSwitch()).not.toBeChecked();
    press('Bad');
    await drawn();
    expect(numberField()).toHaveValue('2');
  });

  it('shows the next map after a rating, with a way back', async () => {
    const random = randomNumbers();
    await openGenerated();
    fireEvent.click(nextSwitch());
    fireEvent.change(screen.getByLabelText('Note'), {
      target: { value: 'too open' },
    });
    press('Bad');
    await drawn();
    expect(numberField()).not.toHaveValue('2');
    expect(screen.getByText('Map 2 saved as Bad.')).toBeVisible();
    expect(pressed('Bad')).toBe('false');
    expect(screen.getByLabelText('Note')).toHaveValue('');
    press('Undo');
    await drawn();
    expect(numberField()).toHaveValue('2');
    expect(pressed('Bad')).toBe('false');
    expect(screen.queryByText(/maps? rated/)).toBeNull();
    expect(screen.queryByText('Map 2 saved as Bad.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Previous Map' })).toBeNull();
    random.mockRestore();
  });

  it('remembers the switch', async () => {
    await openGenerated();
    fireEvent.click(nextSwitch());
    cleanup();
    await openGenerated();
    expect(nextSwitch()).toBeChecked();
  });

  /** A map no try of which can be played: swamp everywhere. */
  const FAILING = {
    site: {
      ...trialSite('valley', 'river', { woods: 'usual', hills: 'usual' }),
      relief: 1,
      moisture: 1,
      vegetation: 1,
      groundCover: [{ terrain: TerrainType.Swamp, share: 1 }],
    },
    seed: 1,
    radius: 8 as const,
    generatorVersion: GENERATOR_VERSION,
  };
  const unit = (unitId: string) => ({
    unitId,
    designation: unitId,
    tonnage: 50,
    bv: 1,
    pilot: null,
  });
  const stored = (recipe: IBattlefieldRecipe) => ({
    version: 1 as const,
    player: [unit('atlas')],
    opponent: [unit('locust')],
    map: { kind: 'generated' as const, recipe },
    seed: 3,
  });
  const reload = async (first: ReturnType<typeof render>) => {
    first.unmount();
    forgetHeldSandboxSetup();
    render(<SandboxPage />);
    await drawn();
  };
  const REPLACED =
    'Your saved map cannot be drawn by this version. Choose a map, or use the one shown. Your units are kept.';

  it('holds Fight on a map that fails its checks', async () => {
    saveSandboxSetup(stored(FAILING));
    render(<SandboxPage />);
    await drawn();
    expect(screen.getByTestId('map-checks')).toHaveTextContent(
      'start hexes for wheels',
    );
    expect(fight()).toBeDisabled();
    expect(fight()).toHaveAccessibleDescription(
      'This map cannot be fought on.',
    );
  });

  /** How many hexes the picture has; the line over it says the levels alone. */
  const drawnHexes = () => screen.queryAllByTestId(/^hex--?\d+--?\d+$/).length;

  it('lets nothing mark the old map while the next one is drawn', async () => {
    await openGenerated();
    fireEvent.change(numberField(), { target: { value: '27' } });
    expect(screen.getByText('Drawing Map 27...')).toBeVisible();
    const picture = () =>
      screen.getByTestId('deployment-zone-svg-container').parentElement;
    expect(picture()).toHaveClass('opacity-40');
    expect(screen.getByRole('button', { name: 'Good' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bad' })).toBeDisabled();
    expect(screen.getByLabelText('Note')).toBeDisabled();
    expect(fight()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Good' }));
    fireEvent.keyDown(document.body, { key: 'g' });
    await drawn();
    expect(countMapMarks()).toBe(0);
    expect(screen.queryByText('Drawing Map 27...')).toBeNull();
    expect(picture()).not.toHaveClass('opacity-40');
  });

  it('draws only the newest choice when one overtakes another', async () => {
    await openGenerated();
    fireEvent.change(numberField(), { target: { value: '77' } });
    await act(() => jest.advanceTimersByTimeAsync(100));
    fireEvent.change(screen.getByLabelText('Size'), {
      target: { value: '12' },
    });
    await drawn();
    expect(fight()).toBeEnabled();
    expect(drawnHexes()).toBe(469);
  });

  it('keeps the drawn size until the new map is drawn', async () => {
    await openGenerated();
    fireEvent.change(screen.getByLabelText('Size'), {
      target: { value: '12' },
    });
    expect(drawnHexes()).toBe(217);
    await drawn();
    expect(drawnHexes()).toBe(469);
  });

  it('saves a chosen tab and a changed generated map by themselves', async () => {
    mockIndex = [];
    const first = render(<SandboxPage />);
    await drawn();
    generated();
    await reload(first);
    expect(screen.getByLabelText('Map Number')).toHaveValue('2');
    cleanup();
    forgetHeldSandboxSetup();
    const second = render(<SandboxPage />);
    await drawn();
    fireEvent.change(numberField(), { target: { value: '8' } });
    await reload(second);
    expect(numberField()).toHaveValue('8');
  });

  it('keeps the units when only the saved map cannot be drawn', async () => {
    const old = stored({ ...FAILING, generatorVersion: 0 });
    localStorage.setItem('mekstation.sandbox.setup', JSON.stringify(old));
    render(<SandboxPage />);
    await drawn();
    expect(sideOf('Your Units')).toHaveTextContent('atlas');
    expect(sideOf('Enemy Units')).toHaveTextContent('locust');
    expect(screen.getByText(REPLACED)).toBeVisible();
    expect(numberField()).toHaveValue('2');
    expect(fight()).toBeDisabled();
    expect(fight()).toHaveAccessibleDescription('Choose a map first.');
    press('New Map');
    await drawn();
    expect(screen.queryByText(REPLACED)).toBeNull();
    expect(fight()).toBeEnabled();
  });

  it('waits for a map over a changed unit and a reload, until one is used', async () => {
    const old = stored({ ...FAILING, generatorVersion: 0 });
    localStorage.setItem('mekstation.sandbox.setup', JSON.stringify(old));
    const first = render(<SandboxPage />);
    await drawn();
    press('Add to Your Units');
    await reload(first);
    expect(sideOf('Your Units')).toHaveTextContent('atlas, player unit');
    expect(screen.getByText(REPLACED)).toBeVisible();
    expect(fight()).toBeDisabled();
    expect(readSandboxSetup()).toBeNull();

    press('Use This Map');
    expect(screen.queryByText(REPLACED)).toBeNull();
    expect(fight()).toBeEnabled();
    expect(readSandboxSetup()?.map).toMatchObject({ recipe: { seed: 2 } });
  });

  it('draws the same hexes again for a long map by code, by undo and as a hexagon', async () => {
    const shape = (value: string) =>
      fireEvent.change(screen.getByLabelText('Map Shape'), {
        target: { value },
      });
    const picture = () =>
      screen.getByTestId('deployment-zone-svg').querySelectorAll('polygon')
        .length
        ? screen.getByTestId('deployment-zone-svg').innerHTML
        : '';
    await openGenerated();
    const hexagon = picture();
    shape('long');
    await drawn();
    expect(drawnHexes()).toBe(877);
    const long = picture();
    const code = recipeText(
      (readSandboxDraft()!.map as { recipe: IBattlefieldRecipe }).recipe,
    );

    // A rating brings up the next long map, and Undo this one again.
    fireEvent.click(nextSwitch());
    press('Good');
    await drawn();
    expect(drawnHexes()).toBe(877);
    expect(picture()).not.toBe(long);
    press('Undo');
    await drawn();
    expect(picture()).toBe(long);
    expect(countMapMarks()).toBe(0);

    shape('hexagon');
    await drawn();
    expect(picture()).toBe(hexagon);

    press('More Map Actions');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Use Map Code' }));
    fireEvent.change(screen.getByLabelText('Map Code'), {
      target: { value: code },
    });
    press('Use Code');
    await drawn();
    expect(picture()).toBe(long);
  });

  it('says nothing of a saved map that can be drawn', async () => {
    saveSandboxSetup(stored({ ...FAILING, seed: 2 }));
    forgetHeldSandboxSetup();
    render(<SandboxPage />);
    await drawn();
    expect(screen.queryByText(REPLACED)).toBeNull();
  });
});

it('takes no choice before the first map, whose picture makes the form anew', async () => {
  jest.useFakeTimers();
  render(<SandboxPage />);
  fireEvent.click(screen.getByRole('tab', { name: 'Generated Maps' }));
  const held = () => screen.getByLabelText('Landform').closest('[inert]');
  expect(held()).not.toBeNull();
  await drawn();
  expect(screen.getByRole('img', { name: 'Map preview' })).toBeVisible();
  expect(held()).toBeNull();
  jest.useRealTimers();
});

it('keeps the settings of a map open when the first map appears', async () => {
  jest.useFakeTimers();
  render(<SandboxPage />);
  fireEvent.click(screen.getByRole('tab', { name: 'Generated Maps' }));
  const line = () => screen.getByRole('button', { name: /^Valley, River/ });
  expect(screen.queryByRole('img', { name: 'Map preview' })).toBeNull();
  fireEvent.click(line());
  await drawn();
  expect(screen.getByRole('img', { name: 'Map preview' })).toBeVisible();
  expect(line()).toHaveAttribute('aria-expanded', 'true');
  jest.useRealTimers();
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

it('leaves them out of the bar of a phone beside one generated map', () => {
  stored(1000);
  render(<SandboxPage />);
  expect(values()).not.toHaveClass('max-md:hidden');
  fireEvent.click(screen.getByRole('tab', { name: 'Generated Maps' }));
  expect(values()).toHaveClass('max-md:hidden');
  // The heading names the map shown.
  expect(screen.getByRole('heading', { name: 'Map 2' })).toBeInTheDocument();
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

it('takes several of one design a side, and removes the last of them', () => {
  render(<SandboxPage />);
  add('Your Units');
  add('Your Units');
  add('Enemy Units');
  expect(screen.getByRole('region', { name: 'Your Units' })).toHaveAttribute(
    'data-copies',
    'true',
  );
  remove('Your Units');
  fireEvent.click(fight());
  expect(readSandboxSetup()?.player.map((unit) => unit.unitId)).toEqual([
    'player-unit',
  ]);
});

it('keeps the last eight designs fought with and offers them to both sides', () => {
  const pick = (unitId: string) => ({
    unitId,
    designation: unitId,
    tonnage: 1,
    bv: 1,
    pilot: null,
  });
  saveSandboxSetup({
    version: 1,
    player: [pick('a'), pick('a')],
    opponent: [pick('b')],
    map: { kind: 'preset', terrain: TerrainPreset.LightWoods, radius: 8 },
    seed: 5,
    recent: ['c', 'd', 'e', 'f', 'g', 'h', 'i', 'b'],
  });
  render(<SandboxPage />);
  fireEvent.click(fight());
  const recent = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  expect(readSandboxSetup()?.recent).toEqual(recent);
  for (const name of ['Your Units', 'Enemy Units'])
    expect(screen.getByRole('region', { name })).toHaveAttribute(
      'data-recent',
      recent.join(' '),
    );
});

const crippled = () =>
  within(screen.getByRole('dialog', { name: 'Battle Options' })).getByRole(
    'checkbox',
    { name: 'Computer Finishes Crippled Units' },
  );

it('lets the computer finish crippled units unless it is switched off', () => {
  render(<SandboxPage />);
  add('Your Units');
  add('Enemy Units');
  expect(
    screen.queryByRole('checkbox', {
      name: 'Computer Finishes Crippled Units',
    }),
  ).toBeNull();
  fireEvent.click(resetsButton());
  expect(crippled()).toBeChecked();
  fireEvent.click(crippled());
  expect(readSandboxSetup()?.finishCrippled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
  fireEvent.click(fight());
  expect(readSandboxSetup()?.finishCrippled).toBe(false);
  cleanup();
  render(<SandboxPage />);
  fireEvent.click(resetsButton());
  expect(crippled()).not.toBeChecked();
});

/** Opens the sheet of many maps of the generated kind. */
async function openMany() {
  fireEvent.click(screen.getByRole('tab', { name: 'Generated Maps' }));
  fireEvent.click(screen.getByRole('button', { name: 'Many Maps' }));
  return screen.findByTestId('many-maps');
}

it('offers One Map and Many Maps for generated maps alone', () => {
  render(<SandboxPage />);
  expect(screen.queryByRole('button', { name: 'Many Maps' })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Generated Maps' }));
  expect(screen.getByRole('button', { name: 'One Map' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.queryByTestId('many-maps')).toBeNull();
});

it('offers no Fight under many maps, only the options', async () => {
  render(<SandboxPage />);
  add('Your Units');
  add('Enemy Units');
  await openMany();
  expect(screen.queryByRole('button', { name: 'Fight' })).toBeNull();
  expect(screen.queryByText('Open one map to fight on it.')).toBeNull();
  expect(resetsButton()).toBeInTheDocument();
});

it('shows in One Map the mark set in the sheet, and keeps it over a reload', async () => {
  const first = render(<SandboxPage />);
  await openMany();
  fireEvent.click(
    await screen.findByRole(
      'button',
      { name: 'Bad, Map 2' },
      { timeout: 8000 },
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open Map 2' }));
  const bad = () => screen.findByRole('button', { name: 'Bad' });
  expect(await bad()).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByTestId('many-maps')).toBeNull();
  first.unmount();
  forgetHeldSandboxSetup();
  render(<SandboxPage />);
  expect(await bad()).toHaveAttribute('aria-pressed', 'true');
}, 20_000);

it('opens the pressed map, and returns to the same sheet', async () => {
  render(<SandboxPage />);
  await openMany();
  fireEvent.click(
    await screen.findByRole(
      'button',
      { name: 'Open Map 3' },
      { timeout: 8000 },
    ),
  );
  expect(await screen.findByLabelText('Map Number')).toHaveValue('3');
  expect(screen.getByRole('heading', { name: 'Map 3' })).toHaveFocus();
  expect(readSandboxDraft()?.map).toMatchObject({
    kind: 'generated',
    recipe: { seed: 3 },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Many Maps' }));
  expect(
    await screen.findByRole(
      'button',
      { name: 'Open Map 2' },
      { timeout: 8000 },
    ),
  ).toBeInTheDocument();
}, 20_000);

const savedWith = (resets: object) =>
  saveSandboxSetup({
    version: 1,
    player: [
      { unitId: 'a', designation: 'Atlas', tonnage: 100, bv: 1, pilot: null },
    ],
    opponent: [
      { unitId: 'b', designation: 'Locust', tonnage: 20, bv: 1, pilot: null },
    ],
    map: { kind: 'preset', terrain: TerrainPreset.Clear, radius: 5 },
    seed: 3,
    resets: resets as never,
  });
const RESETS = {
  unitLost: 'restart',
  eachTurn: { damage: true, heat: false, ammo: false },
};
const LINE = 'Options: Damage Each Round, Restart on Unit Loss';

const NONE = 'Options: No Resets';
const resetsButton = (name: string = NONE) =>
  screen.getByRole('button', { name });
const form = () => screen.queryByRole('dialog', { name: 'Battle Options' });
/** Whether the repeat sign of a button is yellow. */
const signed = (button: HTMLElement) =>
  button.querySelector('[data-icon-name="loop"]')!.getAttribute('class')!;
const box = (name: string) => within(form()!).getByRole('checkbox', { name });
const whenLost = () =>
  within(form()!).getByLabelText('When Any Unit Is Destroyed or Ejects');

it('says beside Fight which resets are on, and starts nothing when pressed', () => {
  savedWith(RESETS);
  render(<SandboxPage />);
  const line = resetsButton(LINE);
  expect(fight().parentElement).toContainElement(line);
  // A phone shows short words, each of them in the name.
  expect(line.querySelector('.md\\:hidden')).toHaveTextContent(
    'Options: Damage, Restart',
  );
  expect(line.querySelector('.max-md\\:hidden')).toHaveTextContent(LINE);
  expect(line).not.toHaveClass('underline');
  expect(signed(line)).toContain('text-accent');
  expect(form()).toBeNull();
  fireEvent.click(line);
  expect(form()).not.toBeNull();
  expect(box('Damage')).toBeChecked();
  expect(box('Heat')).not.toBeChecked();
  expect(box('Ammo')).not.toBeChecked();
  expect(whenLost()).toHaveValue('restart');
  expect(form()).toHaveTextContent('Lost torsos and some critical hits stay.');
  expect(form()).toHaveTextContent(
    'Starts again when any unit is lost. Same map and units, new dice.',
  );
  for (const heading of ['Automatic Resets', 'Computer Player'])
    expect(
      within(form()!).getByRole('heading', { name: heading }),
    ).toBeInTheDocument();
  expect(mockPush).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
  expect(form()).toBeNull();
});

it('saves a reset changed on the setup page at once, for the battle', () => {
  render(<SandboxPage />);
  add('Your Units');
  add('Enemy Units');
  expect(signed(resetsButton())).not.toContain('text-accent');
  fireEvent.click(resetsButton());
  fireEvent.click(box('Heat'));
  expect(readSandboxSetup()?.resets?.eachTurn.heat).toBe(true);
  fireEvent.change(whenLost(), { target: { value: 'respawn' } });
  expect(form()).toHaveTextContent(
    'It comes back where it started, next round.',
  );
  const chosen = {
    unitLost: 'respawn',
    eachTurn: { damage: false, heat: true, ammo: false },
  };
  expect(readSandboxSetup()?.resets).toEqual(chosen);
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
  expect(
    resetsButton('Options: Heat Each Round, Respawn on Unit Loss'),
  ).toBeInTheDocument();
  // Another choice and Fight keep it.
  fireEvent.change(screen.getByLabelText('Size'), { target: { value: '12' } });
  fireEvent.click(fight());
  expect(readSandboxSetup()?.resets).toEqual(chosen);
});

it('takes a reset while Fight is off, before anything else is chosen', () => {
  render(<SandboxPage />);
  expect(fight()).toBeDisabled();
  fireEvent.click(resetsButton());
  fireEvent.click(box('Ammo'));
  expect(readSandboxDraft()?.resets?.eachTurn.ammo).toBe(true);
  expect(box('Ammo')).toBeChecked();
  cleanup();
  forgetHeldSandboxSetup();
  render(<SandboxPage />);
  expect(resetsButton('Options: Ammo Each Round')).toBeInTheDocument();
});

it('shows on the setup page a reset changed in the battle', () => {
  savedWith(RESETS);
  const battle = render(<SandboxResets />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Damage' }));
  battle.unmount();
  render(<SandboxPage />);
  expect(resetsButton('Options: Restart on Unit Loss')).toBeInTheDocument();
});

it('takes a reset in Many Maps', async () => {
  savedWith(RESETS);
  render(<SandboxPage />);
  fireEvent.click(screen.getByRole('tab', { name: 'Generated Maps' }));
  fireEvent.click(screen.getByRole('button', { name: 'Many Maps' }));
  fireEvent.click(resetsButton(LINE));
  fireEvent.click(box('Heat'));
  expect(readSandboxSetup()?.resets?.eachTurn.heat).toBe(true);
});

it('has the options once more among the marked maps, for a phone', async () => {
  render(<SandboxPage />);
  await openMany();
  fireEvent.click(
    await screen.findByRole(
      'button',
      { name: 'Good, Map 2' },
      { timeout: 8000 },
    ),
  );
  const list = screen.getByTestId('marked-maps') as HTMLDetailsElement;
  act(() => {
    list.open = true;
    fireEvent(list, new Event('toggle'));
  });
  const options = within(list).getByRole('button', { name: NONE });
  expect(options.closest('.md\\:hidden')).not.toBeNull();
  // Over the choice of the two maps.
  expect(
    options.compareDocumentPosition(within(list).getByLabelText('First Map')) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
}, 20_000);

it('offers River Tunnel among the terrains, with its map and its units', async () => {
  mockIndex = [
    {
      ...entry('foot-platoon-rifle', 'Foot Platoon', 'Rifle'),
      family: 'infantry',
    },
    entry('wolverine-wvr-6r', 'Wolverine', 'WVR-6R'),
    entry('commando-com-2d', 'Commando', 'COM-2D'),
    entry('jenner-jr7-d', 'Jenner', 'JR7-D'),
    ...PAIR,
  ];
  render(<SandboxPage />);
  await screen.findByText('Hunchback HBK-4G');
  fireEvent.change(screen.getByLabelText('Terrain'), {
    target: { value: 'river-tunnel' },
  });
  expect(
    await screen.findByText(
      'Foot Platoon Rifle, Hunchback HBK-4G, Wolverine WVR-6R, Commando COM-2D',
    ),
  ).toBeInTheDocument();
  expect(sideOf('Enemy Units')).toHaveTextContent(
    'Centurion CN9-A, Jenner JR7-D, Commando COM-2D',
  );
  // One map of one size.
  expect(screen.queryByLabelText('Size')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'New Map' })).toBeNull();
  // Three standing entrances, and one sample in the key.
  expect(screen.getAllByTestId('mark-tunnel')).toHaveLength(4);
  expect(screen.getByText('Tunnel Entrance')).toBeInTheDocument();
  expect(readSandboxSetup()?.map).toEqual({ kind: 'river-tunnel' });

  cleanup();
  render(<SandboxPage />);
  expect(screen.getByLabelText('Terrain')).toHaveValue('river-tunnel');
  fireEvent.change(screen.getByLabelText('Terrain'), {
    target: { value: TerrainPreset.Clear },
  });
  expect(screen.getByLabelText('Size')).toBeInTheDocument();
  expect(readSandboxSetup()?.map).toMatchObject({ kind: 'preset' });
});
