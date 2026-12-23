/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { GamePhase } from '@/types/gameplay';

import type { IDemoMelee, IDemoPlayback, IDemoStep } from '../types';

import { DemoPhaseRail } from '../DemoPhaseRail';
import { MOVE_STEP } from './demoBoard.fixture';

function step(
  id: string,
  phase: GamePhase,
  extra: Partial<IDemoStep> = {},
): IDemoStep {
  return { ...MOVE_STEP, id, phase, title: id, move: undefined, ...extra };
}

const early = (melee: Omit<IDemoMelee, 'window'> = {}) =>
  step('early', GamePhase.PhysicalAttack, {
    melee: { window: 'early', ...melee },
  });

function turn(earlyStep: IDemoStep): IDemoStep[] {
  return [
    step('move', GamePhase.Movement, { move: MOVE_STEP.move }),
    step('lock', GamePhase.Movement, { lock: 'movement' }),
    earlyStep,
    step('declare', GamePhase.WeaponAttack),
  ];
}

function playback(index: number, playStep = jest.fn()): IDemoPlayback {
  return {
    clock: { subscribe: () => () => undefined, getSnapshot: () => 0 },
    index,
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
    playStep,
    seek: jest.fn(),
    restart: jest.fn(),
  };
}

const rail = () => screen.getByRole('navigation', { name: 'Turn sequence' });

describe('the guided battle phase rail', () => {
  it('gives Lock movement its own compact marker that plays the lock step', () => {
    const play = playback(1);
    render(
      <DemoPhaseRail
        steps={turn(early({ attack: 'punch', targetId: 'x', damage: 3 }))}
        playback={play}
      />,
    );
    const lock = within(rail()).getByRole('button', {
      name: 'Go to Lock movement',
    });
    expect(lock).toHaveAttribute('aria-current', 'true');
    expect(lock).toHaveTextContent('Lock movement');
    expect(
      within(rail()).getByRole('button', { name: 'Go to Movement' }),
    ).not.toHaveAttribute('aria-current');
    fireEvent.click(lock);
    expect(play.playStep).toHaveBeenCalledWith(1);
  });

  it('keeps Movement current while units are still moving', () => {
    render(<DemoPhaseRail steps={turn(early())} playback={playback(0)} />);
    expect(
      within(rail()).getByRole('button', { name: 'Go to Movement' }),
    ).toHaveAttribute('aria-current', 'true');
    expect(
      within(rail()).getByRole('button', { name: 'Go to Lock movement' }),
    ).not.toHaveAttribute('aria-current');
  });

  it('marks an Early melee window without attacks, and only then', () => {
    const { unmount } = render(
      <DemoPhaseRail steps={turn(early())} playback={playback(0)} />,
    );
    const empty = within(rail()).getByRole('button', {
      name: 'Go to Early melee, no attacks',
    });
    expect(empty).toHaveTextContent('Early melee');
    expect(empty.querySelector('[data-empty-window]')).toBeInTheDocument();
    unmount();
    render(
      <DemoPhaseRail
        steps={turn(early({ attack: 'punch', targetId: 'x', damage: 3 }))}
        playback={playback(0)}
      />,
    );
    const busy = within(rail()).getByRole('button', {
      name: 'Go to Early melee',
    });
    expect(busy.querySelector('[data-empty-window]')).toBeNull();
  });

  it('offers the actual turn stages in a compact list with no sideways scrolling', () => {
    const play = playback(1);
    const open = jest.fn();
    render(
      <DemoPhaseRail steps={turn(early())} playback={play} onOpen={open} />,
    );
    const button = within(rail()).getByRole('button', {
      name: /Turn 1.*Lock movement/,
    });
    expect(within(rail()).getAllByRole('button')).toHaveLength(1);
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(button);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('never repeats a visible label', () => {
    render(<DemoPhaseRail steps={turn(early())} playback={playback(0)} />);
    const labels = within(rail())
      .getAllByRole('button')
      .map((b) => b.textContent)
      .filter(Boolean);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
