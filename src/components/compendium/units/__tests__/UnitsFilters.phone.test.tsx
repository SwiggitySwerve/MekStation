/**
 * On a phone the unit list starts right under the search box: every filter but
 * the family waits behind the Filters button, which says how many are in use.
 */
import { render, screen, within } from '@testing-library/react';

import { UnitsFilters, type FilterState } from '../UnitsFilters';

const NONE: FilterState = {
  search: '',
  techBase: '',
  weightClass: '',
  rulesLevel: '',
  yearMin: '',
  yearMax: '',
  tonnageMin: '',
  tonnageMax: '',
  bvMin: '',
  bvMax: '',
};

const show = (open: boolean, filters: Partial<FilterState> = {}) =>
  render(
    <UnitsFilters
      filters={{ ...NONE, ...filters }}
      onFilterChange={jest.fn()}
      onClearFilters={jest.fn()}
      showAdvancedFilters={open}
      onToggleAdvancedFilters={jest.fn()}
      counts={null}
    >
      <select aria-label="Unit Family" />
    </UnitsFilters>,
  );

const SELECTS = [/tech base/, /weight class/, /rules level/];

it.each([
  [false, 3],
  [true, 0],
])('folds the selects on a phone while open is %s', (open, folded) => {
  show(open);
  const hidden = SELECTS.filter((name) =>
    screen.getByRole('combobox', { name }).closest('.max-md\\:hidden'),
  );
  expect(hidden).toHaveLength(folded);
  expect(
    screen
      .getByRole('combobox', { name: 'Unit Family' })
      .closest('.max-md\\:hidden'),
  ).toBeNull();
});

it('counts the folded selects on a phone and only the panel elsewhere', () => {
  show(false, { techBase: 'Clan', yearMin: '3050' });
  const button = within(screen.getByRole('button', { name: /^Filters/ }));
  expect(button.getByText('(2)')).toHaveClass('md:hidden');
  expect(button.getByText('(1)')).toHaveClass('max-md:hidden');
});
