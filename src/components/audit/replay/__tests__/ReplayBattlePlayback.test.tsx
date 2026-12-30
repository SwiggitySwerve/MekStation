import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { ReplayControls } from '../ReplayControls';
it('uses the battle playback bar and keeps replay-only controls', () => {
  const onPlay = jest.fn(),
    onStepForward = jest.fn(),
    onGoToEnd = jest.fn(),
    onStop = jest.fn();
  render(
    <ReplayControls
      playbackState="paused"
      onPlay={onPlay}
      onPause={jest.fn()}
      onStepForward={onStepForward}
      onStepBackward={jest.fn()}
      onGoToEnd={onGoToEnd}
      onStop={onStop}
      canStepForward
      canStepBackward
    />,
  );
  const play = screen.getByTestId('replay-btn-play-pause');
  expect(play.closest('[data-battle-playback]')).not.toBeNull();
  for (const [step, direction] of [
    ['back', 'left'],
    ['forward', 'right'],
  ]) {
    const button = screen.getByTestId('replay-btn-step-' + step);
    expect(button).toHaveAttribute('data-battle-action');
    expect(
      button.querySelector('[data-icon-name="chevron-' + direction + '"]'),
    ).toBeTruthy();
  }
  fireEvent.click(play);
  fireEvent.click(screen.getByTestId('replay-btn-step-forward'));
  fireEvent.click(screen.getByTestId('replay-btn-skip-forward'));
  fireEvent.click(screen.getByTestId('replay-btn-stop'));
  for (const action of [onPlay, onStepForward, onGoToEnd, onStop])
    expect(action).toHaveBeenCalledTimes(1);
});
