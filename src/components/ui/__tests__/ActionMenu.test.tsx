import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { ActionMenu } from '../ActionMenu';

const setup = () => {
  const rename = jest.fn();
  const remove = jest.fn();
  render(
    <ActionMenu
      label="More Actions for Atlas"
      items={[
        { label: 'Rename', onSelect: rename },
        { label: 'Delete', onSelect: remove, danger: true },
      ]}
    />,
  );
  const trigger = screen.getByRole('button', {
    name: 'More Actions for Atlas',
  });
  fireEvent.click(trigger);
  return { rename, remove, trigger };
};

it('moves with the arrow keys and wraps', () => {
  setup();
  const [first, last] = screen.getAllByRole('menuitem');
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: 'ArrowUp' });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: 'ArrowDown' });
  expect(first).toHaveFocus();
});

it('closes on Escape and gives the focus back', () => {
  const { trigger } = setup();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(trigger).toHaveFocus();
});

it('runs the chosen action once and closes', () => {
  const { remove, rename } = setup();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  expect(remove).toHaveBeenCalledTimes(1);
  expect(rename).not.toHaveBeenCalled();
  expect(screen.queryByRole('menu')).toBeNull();
});

it('shows nothing without actions', () => {
  const { container } = render(<ActionMenu label="More" items={[]} />);
  expect(container).toBeEmptyDOMElement();
});

describe('where it opens', () => {
  const box = (
    left: number,
    top: number,
    width: number,
    height: number,
  ): DOMRect => ({
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => null,
  });
  /** A page of 390 by 844 px, its button at `top`, and one bar the menu must not cover. */
  const openAt = (top: number, bar: DOMRect): HTMLElement => {
    jest.replaceProperty(window, 'innerHeight', 844);
    jest
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function rect(this: Element) {
        if (this.matches('main')) return box(0, 56, 390, 780);
        if (this.matches('[data-menu-avoid]')) return bar;
        if (this.matches('[role="menu"]')) return box(0, 0, 192, 44);
        return box(320, top, 44, 44);
      });
    render(
      <main>
        <ActionMenu
          label="More"
          items={[{ label: 'Rename', onSelect: jest.fn() }]}
        />
        <div data-menu-avoid />
      </main>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    return screen.getByRole('menu');
  };
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['below when there is room', 200, box(0, 700, 390, 100), 'top-full'],
    ['above when a bar is below', 640, box(0, 700, 390, 100), 'bottom-full'],
    ['above at the end of the page', 790, box(0, 0, 0, 0), 'bottom-full'],
    [
      'beside when both sides are taken',
      70,
      box(0, 120, 390, 40),
      'right-full',
    ],
  ])('%s', (_name, top, bar, place) => {
    expect(openAt(top, bar)).toHaveClass(place);
  });
});
