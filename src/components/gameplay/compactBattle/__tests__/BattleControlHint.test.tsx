import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { installTestPointerEvent } from '../../HexMapDisplay/__tests__/pointerEvent.test-helpers';
import { BattleControlHint } from '../BattleControlHint';

installTestPointerEvent();
const finger = {
  pointerType: 'touch',
  isPrimary: true,
  clientX: 10,
  clientY: 10,
};
function setup() {
  const press = jest.fn();
  render(
    <div>
      <button aria-label="Eject" onClick={press}>
        <svg />
      </button>
      <BattleControlHint />
    </div>,
  );
  const button = screen.getByRole('button');
  fireEvent.pointerDown(button, finger);
  return { button, press };
}
beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});
it('names a held action and consumes only the release click', () => {
  const { button, press } = setup();
  act(() => {
    jest.advanceTimersByTime(550);
  });
  expect(screen.getByRole('tooltip')).toHaveTextContent('Eject');
  fireEvent.pointerUp(button, finger);
  fireEvent.click(button, { detail: 1 });
  expect(press).not.toHaveBeenCalled();
  fireEvent.click(button, { detail: 0 });
  expect(press).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('tooltip')).toBeNull();
});
it('cancels the hint when scrolling, without stealing a later tap', () => {
  const { button, press } = setup();
  fireEvent.pointerMove(button, { ...finger, clientY: 50 });
  act(() => {
    jest.advanceTimersByTime(600);
  });
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.pointerUp(button, finger);
  fireEvent.pointerDown(button, finger);
  fireEvent.pointerUp(button, finger);
  fireEvent.click(button, { detail: 1 });
  expect(press).toHaveBeenCalledTimes(1);
});
