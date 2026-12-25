import { fireEvent, renderHook } from '@testing-library/react';

import { useReplayKeyboardShortcuts } from '../ReplayKeyboardHandler';

it('leaves Ctrl, Meta and Alt combinations to the browser', () => {
  const actions = {
    onPlay: jest.fn(),
    onPause: jest.fn(),
    onStepForward: jest.fn(),
    onStepBackward: jest.fn(),
    onSpeedUp: jest.fn(),
    onSpeedDown: jest.fn(),
    onGoToStart: jest.fn(),
    onGoToEnd: jest.fn(),
  };
  renderHook(() =>
    useReplayKeyboardShortcuts({ ...actions, playbackState: 'paused' }),
  );

  const notPrevented = [
    fireEvent.keyDown(window, { key: '-', ctrlKey: true }),
    fireEvent.keyDown(window, { key: '=', metaKey: true }),
    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true }),
  ];

  expect(notPrevented).toEqual([true, true, true]);
  for (const action of Object.values(actions))
    expect(action).not.toHaveBeenCalled();

  fireEvent.keyDown(window, { key: 'ArrowLeft' });
  expect(actions.onStepBackward).toHaveBeenCalledTimes(1);
});
