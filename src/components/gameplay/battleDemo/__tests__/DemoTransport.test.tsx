/**
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { guidedBattleCatalog } from '@/pages-modules/gameplay/guidedBattleCatalog';

import type { IDemoClock, IDemoPlayback } from '../types';

import { DemoTransport } from '../DemoTransport';
import { createDemoScenario } from '../scenario';
import { DemoImpact } from '../types';
import { THREE_STEPS } from './useDemoPlayback.harness';

interface IManualClock extends IDemoClock {
  readonly set: (value: number) => void;
}

function manualClock(initial = 0): IManualClock {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => value,
    set: (next) => {
      value = next;
      listeners.forEach((listener) => listener());
    },
  };
}

function playback(overrides: Partial<IDemoPlayback> = {}): IDemoPlayback {
  return {
    clock: manualClock(),
    index: 1,
    playing: false,
    speed: 1,
    loop: false,
    pauseAtStepEnd: false,
    ended: false,
    reducedMotion: false,
    toggle: jest.fn(),
    setLoop: jest.fn(),
    setPauseAtStepEnd: jest.fn(),
    setSpeed: jest.fn(),
    playStep: jest.fn(),
    seek: jest.fn(),
    restart: jest.fn(),
    ...overrides,
  };
}

function renderTransport(overrides: Partial<IDemoPlayback> = {}) {
  const value = playback(overrides);
  const view = render(<DemoTransport steps={THREE_STEPS} playback={value} />);
  return { value, ...view };
}

describe('DemoTransport', () => {
  it('names every control and shows the step position', () => {
    renderTransport();
    expect(
      screen.getByRole('group', { name: 'Demo playback' }),
    ).toBeInTheDocument();
    for (const name of [
      'Restart demo',
      'Previous step',
      'Play',
      'Next step',
      'Replay step',
      'Loop step',
      'Pause at step end',
    ]) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeInTheDocument();
      expect(
        Number(button.querySelector('svg')?.getAttribute('width')),
      ).toBeGreaterThanOrEqual(24);
    }
    expect(screen.getByText('Step 2 of 3')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Previous step' }),
    ).toHaveAccessibleDescription('a');
    expect(
      screen.getByRole('button', { name: 'Next step' }),
    ).toHaveAccessibleDescription('c');
    expect(
      screen.getByRole('combobox', { name: 'Playback speed' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['Next step', -1],
    ['Previous step', 1],
  ] as const)(
    'identifies the shot without revealing its result in the %s tooltip',
    (name, offset) => {
      const { steps } = createDemoScenario(1, guidedBattleCatalog());
      const shot = steps.findIndex(
        (step) => step.shot?.impact === DemoImpact.Engine,
      );
      render(
        <DemoTransport
          steps={steps}
          playback={playback({ index: shot + offset })}
        />,
      );
      const button = screen.getByRole('button', { name });
      const preview = 'Lantern fires PPC at Bramble';
      expect(button).toHaveAttribute('title', preview);
      expect(button).toHaveAccessibleDescription(preview);
    },
  );

  it('wires the play, step and restart buttons to the controller', () => {
    const { value } = renderTransport();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous step' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replay step' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restart demo' }));
    expect(value.toggle).toHaveBeenCalledTimes(1);
    expect(value.playStep).toHaveBeenNthCalledWith(1, 0);
    expect(value.playStep).toHaveBeenNthCalledWith(2, 2);
    expect(value.playStep).toHaveBeenNthCalledWith(3, 1);
    expect(value.restart).toHaveBeenCalledTimes(1);
  });

  it('labels the main button by what it will do', () => {
    const { rerender } = renderTransport({ playing: true });
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    rerender(
      <DemoTransport
        steps={THREE_STEPS}
        playback={playback({ index: 2, ended: true })}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Play again' }),
    ).toBeInTheDocument();
  });

  it('keeps focus on disabled step edges and ignores their activation', () => {
    const { value } = renderTransport({ index: 0 });
    const previous = screen.getByRole('button', { name: 'Previous step' });
    expect(previous).toHaveAttribute('aria-disabled', 'true');
    expect(previous).not.toBeDisabled();
    fireEvent.click(previous);
    expect(value.playStep).not.toHaveBeenCalled();
  });

  it('toggles loop and speed', () => {
    const { value } = renderTransport({ loop: true });
    const loop = screen.getByRole('button', { name: 'Loop step' });
    expect(loop).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(loop);
    expect(value.setLoop).toHaveBeenCalledWith(false);

    const speed = screen.getByRole('combobox', { name: 'Playback speed' });
    expect(
      [...(speed as HTMLSelectElement).options].map((o) => o.text),
    ).toEqual(['0.25×', '0.5×', '1×', '2×']);
    fireEvent.change(speed, { target: { value: '0.5' } });
    expect(value.setSpeed).toHaveBeenCalledWith(0.5);
  });

  it('toggles pausing at the end of each step', () => {
    const { value, rerender } = renderTransport();
    const hold = screen.getByRole('button', { name: 'Pause at step end' });
    expect(hold).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(hold);
    expect(value.setPauseAtStepEnd).toHaveBeenCalledWith(true);
    rerender(
      <DemoTransport
        steps={THREE_STEPS}
        playback={playback({ pauseAtStepEnd: true })}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Pause at step end' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('labels per-step progress and a finished step', () => {
    const clock = manualClock(0.25);
    renderTransport({ clock });
    const status = screen.getByTestId('demo-step-progress');
    expect(status).toHaveTextContent('Step 2 of 3');
    expect(status).toHaveTextContent('25% of step');
    act(() => clock.set(1));
    expect(status).toHaveTextContent('Step complete');
    expect(status).not.toHaveTextContent('100%');
  });

  it('scrubs within the step and follows the clock', () => {
    const clock = manualClock(0.25);
    const { value } = renderTransport({ clock });
    const slider = screen.getByRole('slider', { name: 'Step progress' });
    expect(slider).toHaveValue('250');
    expect(slider).toHaveAttribute('aria-valuetext', 'Step 2 of 3, 25%');

    act(() => clock.set(0.5));
    expect(slider).toHaveValue('500');

    fireEvent.change(slider, { target: { value: '750' } });
    expect(value.seek).toHaveBeenCalledWith(0.75);
  });

  it('uses Space and arrows only when nothing else owns the keys', () => {
    const { value } = renderTransport();
    fireEvent.keyDown(document.body, { key: ' ' });
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
    expect(value.toggle).toHaveBeenCalledTimes(1);
    expect(value.playStep).toHaveBeenNthCalledWith(1, 2);
    expect(value.playStep).toHaveBeenNthCalledWith(2, 0);

    const grid = document.createElement('div');
    grid.setAttribute('role', 'grid');
    grid.tabIndex = 0;
    document.body.appendChild(grid);
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(grid, { key: ' ' });
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    fireEvent.keyDown(document.body, { key: 'ArrowRight', ctrlKey: true });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Play' }), {
      key: ' ',
    });
    expect(value.toggle).toHaveBeenCalledTimes(1);
    expect(value.playStep).toHaveBeenCalledTimes(2);
    grid.remove();
    input.remove();
  });

  it('keeps three transport actions on a phone and moves the rest behind options', () => {
    const value = playback();
    const onOptions = jest.fn();
    const onUnits = jest.fn();
    render(
      <DemoTransport
        steps={THREE_STEPS}
        playback={value}
        compact={{ onOptions, onUnits }}
      />,
    );
    for (const name of [
      'Previous step',
      'Next step',
      'Play',
      'Units',
      'Playback options',
    ]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getAllByRole('button')).toHaveLength(5);
    expect(screen.queryByRole('slider')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Units' }));
    fireEvent.click(screen.getByRole('button', { name: 'Playback options' }));
    expect(onUnits).toHaveBeenCalledTimes(1);
    expect(onOptions).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Next step' }), {
      key: 'ArrowLeft',
    });
    expect(value.playStep).toHaveBeenCalledWith(0);
  });

  it('stops listening for keys after unmount', () => {
    const { value, unmount } = renderTransport();
    unmount();
    fireEvent.keyDown(document.body, { key: ' ' });
    expect(value.toggle).not.toHaveBeenCalled();
  });
});
