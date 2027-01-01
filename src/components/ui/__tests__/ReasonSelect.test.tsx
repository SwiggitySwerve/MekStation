import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { ReasonSelect } from '../ReasonSelect';

const OPTIONS = [
  { value: '', label: 'Any' },
  { value: 'none', label: 'None' },
  { value: 'lake', label: 'Lake', reason: 'Lakes freeze below 0 °C.' },
  { value: 'river', label: 'River' },
];
const onChange = jest.fn();
const open = (value = 'none') => {
  render(
    <main>
      <ReasonSelect
        label="Water"
        options={OPTIONS}
        value={value}
        onChange={onChange}
      />
      <div data-menu-avoid />
    </main>,
  );
  fireEvent.keyDown(field(), { key: 'ArrowDown' });
};
const field = () => screen.getByRole('combobox', { name: 'Water' });
const key = (name: string) => fireEvent.keyDown(field(), { key: name });
const marked = () =>
  document.getElementById(field().getAttribute('aria-activedescendant')!)!;

beforeEach(() => onChange.mockReset());
afterEach(() => jest.restoreAllMocks());

it('opens on the chosen entry and goes through all, also one that is off', () => {
  open();
  expect(marked()).toHaveTextContent('None');
  key('ArrowDown');
  expect(marked()).toHaveAccessibleName('Lake. Lakes freeze below 0 °C.');
  key('Enter');
  expect(onChange).not.toHaveBeenCalled();
  expect(field()).toHaveAttribute('aria-expanded', 'true');
  key('ArrowDown');
  key('Enter');
  expect(onChange).toHaveBeenCalledWith('river');
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('goes to the ends, finds by letter and closes without a change', () => {
  open();
  key('End');
  expect(marked()).toHaveTextContent('River');
  key('Home');
  expect(marked()).toHaveTextContent('Any');
  key('l');
  expect(marked()).toHaveTextContent('Lake');
  key('Escape');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

it('says nothing when the chosen entry is chosen again', () => {
  open('river');
  key('Enter');
  expect(onChange).not.toHaveBeenCalled();
});

/** A phone's page, the field at `top` and a bar from 700 on. */
const at = (top: number) => {
  const box = (y: number, height: number) =>
    ({ left: 16, right: 180, top: y, bottom: y + height, height }) as DOMRect;
  jest
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockImplementation(function rect(this: Element) {
      if (this.matches('main')) return box(56, 788);
      if (this.matches('[data-menu-avoid]')) return box(700, 100);
      return box(top, 44);
    });
  jest.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(300);
  Object.assign(window, { innerHeight: 844 });
  open();
  return screen.getByRole('listbox').parentElement!;
};

it('opens below where the list fits, no farther than the bar', () => {
  const list = at(100);
  expect(list).toHaveClass('top-full');
  expect(list).toHaveStyle({ maxHeight: '548px' });
});

it('opens above near the bottom, no farther than the page', () => {
  const list = at(600);
  expect(list).toHaveClass('bottom-full');
  expect(list).toHaveStyle({ maxHeight: '536px' });
});
