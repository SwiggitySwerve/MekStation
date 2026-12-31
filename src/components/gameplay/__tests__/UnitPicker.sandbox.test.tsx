import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { UnitPicker } from '../UnitPicker';
import { filterCatalog } from '../UnitPicker.catalog';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getIndex: async (asked?: { family: string }) => [
      asked?.family === 'vehicles'
        ? {
            id: 'locust-lct-1v',
            family: 'vehicles',
            chassis: 'Scorpion',
            variant: 'Tank',
            tonnage: 25,
          }
        : {
            id: 'locust-lct-1v',
            chassis: 'Locust',
            variant: 'LCT-1V',
            tonnage: 20,
          },
    ],
  }),
}));

const atlas = {
  unitId: 'atlas-as7-d',
  designation: 'Atlas AS7-D',
  tonnage: 100,
  bv: 1897,
  pilot: null,
};
const element = (sandbox?: boolean, units = [atlas]) => (
  <UnitPicker
    side="player"
    title="Your Units"
    maxUnits={4}
    selectedUnits={units}
    sandbox={sandbox}
    onAdd={jest.fn()}
    onRemove={jest.fn()}
  />
);
const picker = (sandbox?: boolean, units = [atlas]) =>
  render(element(sandbox, units));
const catalog = () => screen.getByTestId('player-catalog');
const another = () =>
  screen.queryByRole('button', { name: 'Add Another Unit' });
const miniature = () => screen.queryByLabelText(/^Battle Miniature For/);
const CAPITAL = 'Capital ships are read-only.';

it('says that a chosen unit needs a pilot, as before', () => {
  picker();
  expect(screen.getByTestId('player-selected-units')).toHaveTextContent(
    'pilot needed',
  );
});

it('never says it where the units need none', () => {
  picker(true);
  expect(screen.getByTestId('player-selected-units')).not.toHaveTextContent(
    'pilot needed',
  );
});

it('keeps Battle Value and its unit on one line', () => {
  picker(true);
  expect(
    within(screen.getByTestId('player-selected-units')).getByText('1,897 BV'),
  ).toHaveClass('whitespace-nowrap');
});

it('claims no Battle Value where the catalog gives none', () => {
  render(
    <UnitPicker
      side="player"
      title="Your Units"
      maxUnits={4}
      selectedUnits={[{ ...atlas, bv: 0 }]}
      onAdd={jest.fn()}
      onRemove={jest.fn()}
    />,
  );
  expect(screen.getByTestId('player-selected-units')).not.toHaveTextContent(
    'BV',
  );
});

it('folds the catalog on a phone once the side has a unit', () => {
  picker(true);
  // Wide screens keep it open: the fold holds below `md` only.
  expect(catalog()).toHaveClass('max-md:hidden');
  fireEvent.click(another()!);
  expect(catalog()).not.toHaveClass('max-md:hidden');
  expect(another()).toBeNull();
});

it('folds it again after the next unit', () => {
  const view = picker(true);
  fireEvent.click(another()!);
  view.rerender(element(true, [atlas, { ...atlas, unitId: 'second' }]));
  expect(catalog()).toHaveClass('max-md:hidden');
});

it('keeps the catalog of an empty side open', () => {
  picker(true, []);
  expect(catalog()).not.toHaveClass('max-md:hidden');
  expect(another()).toBeNull();
});

it('folds Battle Miniature behind a button in the sandbox only', () => {
  const view = picker(true);
  const button = screen.getByRole('button', { name: 'Battle Miniature' });
  expect(miniature()).toBeNull();
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(miniature()).toBeInTheDocument();
  view.unmount();

  picker();
  expect(miniature()).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Battle Miniature' })).toBeNull();
  expect(another()).toBeNull();
});

it('speaks of capital ships only when aerospace is chosen', () => {
  picker(true, []);
  expect(screen.queryByText(CAPITAL)).toBeNull();
  fireEvent.change(screen.getByLabelText('Unit family for Your Units'), {
    target: { value: 'aerospace' },
  });
  expect(screen.getByText(CAPITAL)).toBeInTheDocument();
});

it('writes Add and Remove as ordinary text, inside one frame less', async () => {
  picker(true);
  expect(screen.getByRole('button', { name: /^Remove/ })).toHaveClass(
    'text-text-theme-primary',
  );
  const add = await screen.findByRole('button', { name: 'Add Locust LCT-1V' });
  expect(add.lastElementChild).toHaveClass('text-text-theme-primary');
  expect(screen.getByText('3D')).not.toHaveClass('border');
});

const VALUES = { 'atlas-as7-d': 1897, 'locust-lct-1v': 432 };
const valued = (units: readonly (typeof atlas)[], onAdd = jest.fn()) =>
  render(
    <UnitPicker
      side="player"
      title="Your Units"
      maxUnits={4}
      selectedUnits={units}
      sandbox
      battleValues={VALUES}
      onAdd={onAdd}
      onRemove={jest.fn()}
    />,
  );
const bare = { ...atlas, bv: 0 };
const total = () => screen.queryByTestId('player-battle-value');

it('shows Battle Value on chosen units and as the total of the side', () => {
  valued([bare, { ...bare, unitId: 'locust-lct-1v' }]);
  expect(screen.getByTestId('player-selected-units')).toHaveTextContent(
    '1,897 BV',
  );
  expect(total()).toHaveTextContent('Battle Value 2,329');
});

it('shows it in the list and hands it on with the unit', async () => {
  const onAdd = jest.fn();
  valued([], onAdd);
  const row = await screen.findByRole('button', { name: 'Add Locust LCT-1V' });
  expect(row).toHaveTextContent('432 BV');
  fireEvent.click(row);
  expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ bv: 432 }));
  expect(total()).toBeNull();
});

it('gives no total while one unit has no value', () => {
  valued([bare, { ...bare, unitId: 'unknown' }]);
  expect(total()).toBeNull();
  expect(screen.queryByText('0 BV')).toBeNull();
});

const locust = { ...atlas, unitId: 'locust-lct-1v', designation: 'Locust' };
const swap = (units: readonly (typeof atlas)[]) => {
  const onAdd = jest.fn();
  const onReplace = jest.fn();
  const view = render(
    <UnitPicker
      side="player"
      title="Your Units"
      maxUnits={2}
      sandbox
      selectedUnits={units}
      onAdd={onAdd}
      onReplace={onReplace}
      onRemove={jest.fn()}
    />,
  );
  return { onAdd, onReplace, view };
};
const replaceAtlas = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Replace Atlas AS7-D' }));
const replacing = () => screen.queryByTestId('player-replacing');
/** The list's Locust, to add or, while a unit is replaced, to put there. */
const addLocust = () =>
  screen.findByRole('button', { name: /^(Add|Replace With) Locust LCT-1V$/ });

it('offers Replace beside Remove in the sandbox only', () => {
  picker();
  expect(screen.queryByRole('button', { name: /^Replace/ })).toBeNull();
});

it('opens the folded list for Replace and says whose place is taken', async () => {
  const { onAdd, onReplace } = swap([atlas]);
  expect(catalog()).toHaveClass('max-md:hidden');
  replaceAtlas();
  expect(catalog()).not.toHaveClass('max-md:hidden');
  expect(replacing()).toHaveTextContent('Replacing Atlas AS7-D');
  fireEvent.click(await addLocust());
  expect(onReplace).toHaveBeenCalledWith(
    'atlas-as7-d',
    expect.objectContaining({ unitId: 'locust-lct-1v' }),
  );
  expect(onAdd).not.toHaveBeenCalled();
  expect(replacing()).toBeNull();
});

it('replaces a unit of a full side', async () => {
  const { onReplace } = swap([atlas, { ...atlas, unitId: 'second' }]);
  expect(screen.getByTestId('player-roster-full-msg')).toHaveTextContent(
    'All 2 places are taken. Replace or remove a unit.',
  );
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Replace Atlas AS7-D' })[0]!,
  );
  expect(screen.queryByTestId('player-roster-full-msg')).toBeNull();
  fireEvent.click(await addLocust());
  expect(onReplace).toHaveBeenCalledWith(
    'atlas-as7-d',
    expect.objectContaining({ unitId: 'locust-lct-1v' }),
  );
});

it('ends Replace at Cancel, and the next Add adds', async () => {
  const { onAdd, onReplace } = swap([atlas]);
  replaceAtlas();
  fireEvent.click(within(replacing()!).getByRole('button', { name: 'Cancel' }));
  expect(replacing()).toBeNull();
  expect(catalog()).toHaveClass('max-md:hidden');
  fireEvent.click(await addLocust());
  expect(onAdd).toHaveBeenCalled();
  expect(onReplace).not.toHaveBeenCalled();
});

it('gives the three buttons of a unit one look and an icon each', () => {
  swap([atlas]);
  const buttons = [
    'Battle Miniature',
    'Replace Atlas AS7-D',
    'Remove Atlas AS7-D',
  ].map((name) => screen.getByRole('button', { name }));
  expect(new Set(buttons.map((each) => each.className)).size).toBe(1);
  expect(
    buttons.map((each) =>
      each.querySelector('[data-icon-name]')?.getAttribute('data-icon-name'),
    ),
  ).toEqual(['mech', 'swap', 'trash']);
});

it('keeps a long name on one line', () => {
  picker(true);
  expect(screen.getByText('Atlas AS7-D')).toHaveClass('truncate');
});

it('says one short line under the miniature', () => {
  picker(true);
  fireEvent.click(screen.getByRole('button', { name: 'Battle Miniature' }));
  expect(
    screen.getByText('Appearance only, on this device.'),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('Applies to this design on this device.'),
  ).toBeNull();
  expect(
    screen.queryByText('Appearance only. Equipment stays the same.'),
  ).toBeNull();
});

it('says what to do when nothing matches', async () => {
  picker(true, []);
  await addLocust();
  fireEvent.change(screen.getByLabelText('Search units for Your Units'), {
    target: { value: 'zzzz' },
  });
  expect(screen.getByTestId('player-no-results')).toHaveTextContent(
    'No units match. Clear the search or choose another weight.',
  );
});

it('offers no further unit to a full side', () => {
  picker(true, [
    atlas,
    ...['b', 'c', 'd'].map((id) => ({ ...atlas, unitId: id })),
  ]);
  expect(another()).toBeNull();
});

it('looks a value up with the unit’s family', async () => {
  render(
    <UnitPicker
      side="player"
      title="Your Units"
      maxUnits={4}
      selectedUnits={[]}
      sandbox
      battleValues={{ ...VALUES, 'vehicles:locust-lct-1v': 99 }}
      onAdd={jest.fn()}
      onRemove={jest.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Unit family for Your Units'), {
    target: { value: 'vehicles' },
  });
  expect(
    await screen.findByRole('button', { name: 'Add Scorpion Tank' }),
  ).toHaveTextContent('99 BV');
});

it('keeps a unit’s own value over the catalog’s', () => {
  valued([{ ...atlas, bv: 1000 }]);
  expect(total()).toHaveTextContent('Battle Value 1,000');
});

it('gives no total in the ordinary picker', () => {
  picker();
  expect(total()).toBeNull();
});

it('offers no miniature for a unit without a model', () => {
  picker(true, [{ ...atlas, unitId: 'no-such-model' }]);
  expect(screen.queryByRole('button', { name: 'Battle Miniature' })).toBeNull();
});

it('names the act and offers every unit while it replaces one', async () => {
  swap([atlas]);
  const search = screen.getByTestId('player-search-input');
  fireEvent.change(search, { target: { value: 'nothing like it' } });
  replaceAtlas();
  expect(search).toHaveValue('');
  expect(
    await screen.findByRole('button', { name: 'Replace With Locust LCT-1V' }),
  ).toHaveTextContent('Replace');
  expect(screen.queryByRole('button', { name: /^Add Locust/ })).toBeNull();
});

it('keeps a variant whole and its facts on their own line on a phone', async () => {
  picker(true, []);
  const row = await screen.findByRole('button', { name: 'Add Locust LCT-1V' });
  expect(within(row).getByText('LCT-1V')).toHaveClass('whitespace-nowrap');
  expect(within(row).getByText('20T').closest('[data-unit-facts]')).toHaveClass(
    'max-md:block',
  );
});

it('lists a chosen design again when a side may hold copies', async () => {
  const locust = { ...atlas, unitId: 'locust-lct-1v', designation: 'Locust' };
  const add = () => screen.queryByRole('button', { name: 'Add Locust LCT-1V' });
  const onRemove = jest.fn();
  const view = render(
    <UnitPicker
      side="player"
      title="Your Units"
      maxUnits={4}
      selectedUnits={[locust, locust]}
      sandbox
      copies
      onAdd={jest.fn()}
      onRemove={onRemove}
    />,
  );
  expect(
    await screen.findByRole('button', { name: 'Add Locust LCT-1V' }),
  ).toBeInTheDocument();
  expect(
    within(screen.getByTestId('player-selected-units')).getAllByRole(
      'listitem',
    ),
  ).toHaveLength(2);
  view.unmount();

  picker(true, [locust]);
  await screen.findByTestId('player-no-results');
  expect(add()).toBeNull();
});

it('lists the designs used last first, the latest before the others', () => {
  const entry = (id: string) => ({
    id,
    chassis: id,
    variant: '',
    tonnage: 50,
    path: id,
  });
  const { entries } = filterCatalog({
    catalog: ['a', 'b', 'c', 'd'].map(entry) as never,
    selectedUnits: [],
    searchQuery: '',
    tonnageFilter: 'all',
    recent: ['c', 'b', 'gone'],
  });
  expect(entries.map(({ id }) => id)).toEqual(['c', 'b', 'a', 'd']);
});
