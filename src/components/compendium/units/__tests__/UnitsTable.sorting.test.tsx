/**
 * Compendium unit table column sorting must be reachable from the keyboard:
 * each sortable header exposes a real button, and the active column reports
 * its direction through `aria-sort`.
 */
import { fireEvent, render, screen } from '@testing-library/react';

import type { IUnitEntry } from '@/types/pages';

import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { Era } from '@/types/temporal/Era';

import type { SortColumn, SortDirection } from '../units.helpers';

import { UnitsTable } from '../UnitsTable';

const units = [
  {
    id: 'atlas-as7-d',
    name: 'Atlas AS7-D',
    chassis: 'Atlas',
    variant: 'AS7-D',
    tonnage: 100,
    techBase: TechBase.INNER_SPHERE,
    era: Era.LATE_SUCCESSION_WARS,
    weightClass: WeightClass.ASSAULT,
    unitType: 'BattleMech',
    rulesLevel: 'STANDARD',
  } as IUnitEntry,
];

function renderTable(
  sort: { column: SortColumn; direction: SortDirection },
  onSort: (column: SortColumn) => void = () => undefined,
) {
  return render(<UnitsTable units={units} sort={sort} onSort={onSort} />);
}

function header(label: string): HTMLElement {
  const cell = screen
    .getByRole('button', { name: `Sort by ${label}` })
    .closest('th');
  if (!cell) throw new Error(`no header cell for ${label}`);
  return cell;
}

describe('UnitsTable sortable headers', () => {
  it('exposes every sortable column as a button that sorts by that column', () => {
    const onSort = jest.fn();
    renderTable({ column: 'chassis', direction: 'asc' }, onSort);

    const expected: Array<[string, SortColumn]> = [
      ['Chassis', 'chassis'],
      ['Model', 'variant'],
      ['Weight', 'tonnage'],
      ['Year', 'year'],
      ['Class', 'weightClass'],
      ['Tech', 'techBase'],
      ['Type', 'unitType'],
      ['Level', 'rulesLevel'],
      ['BV', 'bv'],
    ];
    for (const [label, column] of expected) {
      const button = screen.getByRole('button', {
        name: new RegExp(`^Sort by ${label}`),
      });
      expect(button).toHaveAttribute('type', 'button');
      button.focus();
      expect(button).toHaveFocus();
      fireEvent.click(button);
      expect(onSort).toHaveBeenLastCalledWith(column);
    }
    expect(onSort).toHaveBeenCalledTimes(expected.length);
  });

  it('reports the active column direction with aria-sort and leaves others unsorted', () => {
    const { rerender } = renderTable({ column: 'tonnage', direction: 'asc' });

    expect(header('Weight')).toHaveAttribute('aria-sort', 'ascending');
    expect(header('Chassis')).toHaveAttribute('aria-sort', 'none');

    rerender(
      <UnitsTable
        units={units}
        sort={{ column: 'tonnage', direction: 'desc' }}
        onSort={() => undefined}
      />,
    );
    expect(header('Weight')).toHaveAttribute('aria-sort', 'descending');
  });

  it('does not sort when the header cell outside the button is clicked', () => {
    const onSort = jest.fn();
    renderTable({ column: 'chassis', direction: 'asc' }, onSort);

    fireEvent.click(header('Model'));
    expect(onSort).not.toHaveBeenCalled();
  });
});

it('leaves out the columns the page names as empty for the whole list', () => {
  render(
    <UnitsTable
      units={units}
      sort={{ column: 'chassis', direction: 'asc' }}
      onSort={() => undefined}
      hiddenColumns={['tonnage', 'weightClass', 'bv']}
    />,
  );
  expect(
    screen.getAllByRole('columnheader').map((cell) => cell.textContent),
  ).toEqual(['Chassis', 'Model', 'Year', 'Tech', 'Type', 'Level']);
});
