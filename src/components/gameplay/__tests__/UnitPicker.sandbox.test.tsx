import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { UnitPicker } from '../UnitPicker';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getIndex: async () => [
      {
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
  expect(total()).toHaveTextContent('2,329 BV');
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
