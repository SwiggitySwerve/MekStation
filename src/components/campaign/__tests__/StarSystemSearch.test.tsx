import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';

import type { IStarSystem } from '@/types/starmap/StarSystem';

import { StarSystemSearch } from '../StarSystemSearch';

const system = (name: string, population = 0): IStarSystem => ({
  id: name.toLowerCase().replaceAll(' ', '-'),
  name,
  position: { x: 0, y: 0 },
  faction: 'Federated Suns',
  factionCodes: ['FS'],
  ownerColors: ['#0072bc'],
  color: '#ffdd00',
  isClan: false,
  isAbandoned: false,
  isCapital: false,
  population,
});

const SYSTEMS = [
  system('Terra', 10),
  system('Port Avalon', 9),
  system('Avalon', 1),
  system('New Avalon', 7),
  system('Avalon Two', 5),
  system('St. Ives', 3),
  system('Château', 2),
  ...Array.from({ length: 20 }, (_, index) => system(`Zeta ${index}`)),
];

const onSelect = jest.fn();

function Search(): React.ReactElement {
  const [id, setId] = useState('terra');
  return (
    <StarSystemSearch
      label="Destination"
      systems={SYSTEMS}
      selected={SYSTEMS.find((one) => one.id === id)}
      onSelect={(chosen) => {
        onSelect(chosen);
        setId(chosen);
      }}
    />
  );
}

const box = (): HTMLElement =>
  screen.getByRole('combobox', { name: 'Destination' });
const options = (): (string | null)[] =>
  screen
    .queryAllByRole('option')
    .map((option) => option.children[1].textContent);

beforeEach(() => {
  onSelect.mockClear();
  render(<Search />);
});

it('lists names that begin with the text first, larger worlds first', async () => {
  expect(box()).toHaveValue('Terra');
  await userEvent.type(box(), 'aval', { initialSelectionStart: 0 });
  // The old name was selected on focus, so typing replaces it.
  await userEvent.clear(box());
  await userEvent.type(box(), 'aval');
  expect(options()).toEqual([
    'Avalon Two',
    'Avalon',
    'Port Avalon',
    'New Avalon',
  ]);
  expect(onSelect).not.toHaveBeenCalled();
});

it('chooses with the keyboard', async () => {
  await userEvent.clear(box());
  await userEvent.type(box(), 'avalon{ArrowDown}');
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent(
    /^Avalon/,
  );
  await userEvent.keyboard('{ArrowDown}{Enter}');
  expect(onSelect).toHaveBeenCalledWith('port-avalon');
  expect(box()).toHaveValue('Port Avalon');
  expect(options()).toEqual([]);
});

it('chooses with a press', async () => {
  await userEvent.clear(box());
  await userEvent.type(box(), 'new');
  await userEvent.click(screen.getByRole('option'));
  expect(onSelect).toHaveBeenCalledWith('new-avalon');
});

it.each([
  ['st ives', 'St. Ives'],
  ['chateau', 'Château'],
])('finds %s without its marks', async (text, name) => {
  await userEvent.clear(box());
  await userEvent.type(box(), text);
  expect(options()).toEqual([name]);
});

it('shows twelve and says how many more there are', async () => {
  await userEvent.clear(box());
  await userEvent.type(box(), 'zeta');
  expect(options()).toHaveLength(12);
  expect(screen.getByRole('status')).toHaveTextContent('8 more');
});

it('keeps the old choice after Escape and when nothing is found', async () => {
  await userEvent.clear(box());
  await userEvent.type(box(), 'xyz{Enter}');
  expect(screen.getByRole('status')).toHaveTextContent('No system');
  await userEvent.keyboard('{Escape}');
  expect(box()).toHaveValue('Terra');
  expect(onSelect).not.toHaveBeenCalled();
});

it('finds a renamed world by either name, and lists the name of the day', async () => {
  cleanup();
  render(
    <StarSystemSearch
      label="Destination"
      systems={[{ ...system('Trip'), otherNames: ['Adhara'] }]}
      onSelect={onSelect}
    />,
  );
  for (const [typed, listed] of [
    ['adhar', 'Trip (Also Adhara)'],
    ['tri', 'Trip'],
  ] as const) {
    await userEvent.clear(box());
    await userEvent.type(box(), typed);
    expect(options()).toEqual([listed]);
  }
});

it('opens above a field near the bottom of the page', async () => {
  cleanup();
  const user = userEvent.setup();
  const box = (top: number, height: number) =>
    ({ left: 16, right: 374, top, bottom: top + height, height }) as DOMRect;
  jest
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: Element) {
      return this.tagName === 'MAIN' ? box(60, 600) : box(560, 60);
    });
  render(
    <main>
      <Search />
    </main>,
  );
  await user.type(screen.getByRole('combobox'), 'zeta');
  expect(screen.getByRole('listbox').parentElement).toHaveClass('bottom-full');
  // From the top of the page to the field, less the gaps.
  expect(screen.getByRole('listbox').parentElement).toHaveStyle({
    maxHeight: '492px',
  });
  jest.restoreAllMocks();
});
