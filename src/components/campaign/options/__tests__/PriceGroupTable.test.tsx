/** Prices and buying rules by group, as the player reads and sets them. */
import { fireEvent, render, screen, within } from '@testing-library/react';

import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import {
  priceCellId,
  type PriceGroupSettings,
} from '@/types/campaign/options/priceGroups';

import { PriceGroupTable, type PriceGroupTableProps } from '../PriceGroupTable';

const onChange = jest.fn();

function show(
  priceGroups: PriceGroupSettings = {},
  props: Partial<PriceGroupTableProps> = {},
) {
  const options = { ...createDefaultCampaignOptions(), priceGroups };
  return render(
    <PriceGroupTable options={options} onChange={onChange} {...props} />,
  );
}

const number = (name: string) =>
  screen.getByRole('spinbutton', { name: `Price multiplier: ${name}` });
const buyable = (name: string) =>
  screen.getByRole('checkbox', { name: `May Be Bought: ${name}` });
const row = (id: string) => screen.queryByTestId(`price-row-${id}`);
const open = (label: string) =>
  fireEvent.click(screen.getByRole('button', { name: `Open ${label}` }));
const type = (name: string, value: string) => {
  fireEvent.change(number(name), { target: { value } });
  fireEvent.blur(number(name));
};
const DROPSHIPS = priceCellId('dropShip', 'clan');

beforeEach(() => onChange.mockClear());

it('shows the wider number where a group has none, and says whose', () => {
  show({ [DROPSHIPS]: { multiplier: 3, mayBuy: false } });
  expect(row('dropShip/spheroid')).toBeNull();
  open('DropShips');
  expect(number('Spheroid DropShips, Clan')).toHaveValue(3);
  expect(buyable('Spheroid DropShips, Clan')).not.toBeChecked();
  const inside = within(row('dropShip/spheroid')!);
  expect(inside.getByText('From DropShips')).toBeInTheDocument();
  expect(inside.queryByText(/All Units/)).not.toBeInTheDocument();
  expect(number('DropShips, Clan')).toHaveValue(3);
  expect(
    within(row('dropShip')!).queryByText('From DropShips'),
  ).not.toBeInTheDocument();
});

it('sends a typed number as the group’s own, and nothing while typing', () => {
  show({ [DROPSHIPS]: { multiplier: 3 } });
  open('DropShips');
  fireEvent.change(number('Spheroid DropShips, Clan'), {
    target: { value: '1.5' },
  });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.blur(number('Spheroid DropShips, Clan'));
  expect(onChange).toHaveBeenCalledWith('dropShip/spheroid', 'clan', {
    multiplier: 1.5,
  });
});

it('keeps the number when buying is switched, and back again', () => {
  show({ [DROPSHIPS]: { multiplier: 3 } });
  fireEvent.click(buyable('DropShips, Clan'));
  expect(onChange).toHaveBeenLastCalledWith('dropShip', 'clan', {
    multiplier: 3,
    mayBuy: false,
  });
  type('DropShips, Clan', '');
  expect(onChange).toHaveBeenLastCalledWith('dropShip', 'clan', undefined);
});

it('resets only what has a value of its own', () => {
  show({ [DROPSHIPS]: { multiplier: 3 } });
  expect(
    screen.queryByRole('button', { name: 'Reset DropShips, Mixed' }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Reset DropShips, Clan' }),
  );
  expect(onChange).toHaveBeenCalledWith('dropShip', 'clan', undefined);
});

it('refuses a number out of range and says why', () => {
  show();
  type('DropShips, Clan', '-1');
  expect(screen.getByRole('alert')).toHaveTextContent('from 0 to 100');
  expect(onChange).not.toHaveBeenCalled();
});

it('sets the root number and only shows its buying rule', () => {
  show();
  type('All Units, Clan', '2');
  expect(onChange).toHaveBeenCalledWith('units', 'clan', { multiplier: 2 });
  expect(buyable('All Units, Clan')).toBeDisabled();
  expect(
    within(row('units')!).getByText(
      /Change it with Allow Clan Equipment, under /,
    ),
  ).toBeInTheDocument();
});

it('counts the changed cells inside a closed row', () => {
  show({
    [priceCellId('dropShip/spheroid', 'clan')]: { multiplier: 2 },
    [priceCellId('dropShip/aerodyne/small', 'shared')]: { mayBuy: false },
  });
  expect(within(row('dropShip')!).getByText('2 changed inside')).toBeVisible();
  open('DropShips');
  expect(
    within(row('dropShip')!).queryByText(/changed inside/),
  ).not.toBeInTheDocument();
});

it('shows one column for one technology', () => {
  show({}, { tech: 'shared' });
  expect(number('All Units, Mixed')).toBeInTheDocument();
  expect(number('All Equipment, Common')).toBeInTheDocument();
  expect(
    screen.queryByRole('spinbutton', {
      name: 'Price multiplier: All Units, Clan',
    }),
  ).not.toBeInTheDocument();
});

it('opens the groups a search names, with the rows above them', () => {
  show({}, { search: 'spheroid' });
  for (const id of [
    'units',
    'dropShip',
    'dropShip/spheroid',
    'dropShip/spheroid/large',
  ])
    expect(row(id)).not.toBeNull();
  expect(row('dropShip/aerodyne')).toBeNull();
  expect(row('mech')).toBeNull();
  expect(
    screen.queryByRole('table', { name: 'Equipment Prices' }),
  ).not.toBeInTheDocument();
});

it('changes nothing while locked', () => {
  show(
    { [DROPSHIPS]: { multiplier: 3 } },
    { lockedReason: 'Only the host can change the options.' },
  );
  expect(number('DropShips, Clan')).toBeDisabled();
  expect(buyable('DropShips, Clan')).toBeDisabled();
  expect(
    screen.queryByRole('button', { name: 'Reset DropShips, Clan' }),
  ).not.toBeInTheDocument();
});

it('follows the edited row with its example', () => {
  show();
  const example = screen.getByTestId('price-example-units');
  expect(example).toHaveTextContent('Locust LCT-1V');
  fireEvent.focus(number('DropShips, Inner Sphere'));
  expect(example).toHaveTextContent('Union');
});

it('shows only the wanted groups and the rows above them', () => {
  show(
    { [DROPSHIPS]: { multiplier: 3 } },
    { only: new Set(['dropShip/spheroid']) },
  );
  for (const id of ['units', 'dropShip', 'dropShip/spheroid'])
    expect(row(id)).not.toBeNull();
  expect(row('dropShip/aerodyne')).toBeNull();
  expect(row('mech')).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Close DropShips' }),
  ).not.toBeInTheDocument();
});

it('drops a refused number when a reset changes the stored one', () => {
  const stored = { [priceCellId('dropShip', 'clan')]: { multiplier: 3 } };
  const { rerender } = show(stored);
  type('DropShips, Clan', '-1');
  expect(screen.getByRole('alert')).toBeInTheDocument();

  rerender(
    <PriceGroupTable
      options={createDefaultCampaignOptions()}
      onChange={onChange}
    />,
  );
  expect(number('DropShips, Clan')).toHaveValue(1);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(number('DropShips, Clan')).not.toHaveAttribute('aria-invalid');
});
