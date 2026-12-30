import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { GamePhase } from '@/types/gameplay';

import type { IDemoMelee, IDemoStep } from '../types';

import { DemoPhaseRail } from '../DemoPhaseRail';
import { DemoImpact } from '../types';
import { MOVE_STEP, demoPlayback } from './demoBoard.fixture';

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

const playback = (index: number, playStep = jest.fn()) =>
  demoPlayback({
    clock: { subscribe: () => () => undefined, getSnapshot: () => 0 },
    index,
    playStep,
  });

const rail = () => screen.getByRole('navigation', { name: 'Turn Sequence' });

describe('the guided battle phase rail', () => {
  it('gives Lock Movement its own compact marker that plays the lock step', () => {
    const play = playback(1);
    render(
      <DemoPhaseRail
        steps={turn(early({ attack: 'punch', targetId: 'x', damage: 3 }))}
        playback={play}
      />,
    );
    const lock = within(rail()).getByRole('button', {
      name: 'Go to Lock Movement',
    });
    expect(lock).toHaveAttribute('aria-current', 'true');
    expect(lock).toHaveTextContent('Lock Movement');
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
      within(rail()).getByRole('button', { name: 'Go to Lock Movement' }),
    ).not.toHaveAttribute('aria-current');
  });

  it('marks an Early Melee window without attacks, and only then', () => {
    const { unmount } = render(
      <DemoPhaseRail steps={turn(early())} playback={playback(0)} />,
    );
    const empty = within(rail()).getByRole('button', {
      name: 'Go to Early Melee, no attacks',
    });
    expect(empty).toHaveTextContent('Early Melee');
    expect(empty.querySelector('[data-empty-window]')).toBeInTheDocument();
    unmount();
    render(
      <DemoPhaseRail
        steps={turn(early({ attack: 'punch', targetId: 'x', damage: 3 }))}
        playback={playback(0)}
      />,
    );
    const busy = within(rail()).getByRole('button', {
      name: 'Go to Early Melee',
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
      name: /^T1 Lock Movement, turn 1$/,
    });
    expect(within(rail()).getAllByRole('button')).toHaveLength(1);
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button).toHaveAttribute(
      'title',
      'Turn 1 · Lock Movement · Turn Sequence',
    );
    fireEvent.click(button);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('keeps the turn picker neutral about the outcome of a future shot', () => {
    const steps = [
      ...turn(early()),
      step('Review', GamePhase.WeaponAttack, {
        shot: {
          impact: DemoImpact.Miss,
          weaponName: 'PPC',
          payload: {
            attackerId: 'alpha',
            targetId: 'ogre',
            weaponId: 'PPC',
            roll: 2,
            toHitNumber: 10,
            hit: false,
          },
        },
      }),
    ];
    const play = playback(0);
    render(<DemoPhaseRail steps={steps} playback={play} expanded />);
    const review = within(rail()).getByRole('button', {
      name: 'Go to Shot Review',
    });
    expect(review.querySelector('[data-icon-name="notebook"]')).not.toBeNull();
    for (const button of within(rail()).getAllByRole('button')) {
      expect(button).toHaveAttribute('title');
      expect(button.querySelector('svg')).not.toBeNull();
    }
    fireEvent.click(review);
    expect(play.playStep).toHaveBeenCalledWith(4);
  });
});
