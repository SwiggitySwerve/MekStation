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
