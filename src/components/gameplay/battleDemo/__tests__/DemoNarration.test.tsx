import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import { guidedBattleCatalog } from '@/pages-modules/gameplay/guidedBattleCatalog';
import { GamePhase } from '@/types/gameplay';

import { DemoNarration } from '../DemoNarration';
import { createDemoScenario } from '../scenario';
import { DEMO_IMPACT_PROGRESS, DemoImpact, type IDemoStep } from '../types';
import {
  JUMP_STEP,
  KILL_STEP,
  OGRE,
  demoUnit,
  testClock,
} from './demoBoard.fixture';

const REVIEW: IDemoStep = {
  ...KILL_STEP,
  shot: {
    weaponName: 'PPC',
    impact: DemoImpact.Engine,
    payload: {
      attackerId: 'alpha',
      targetId: OGRE.unitId,
      weaponId: 'ppc',
      toHitNumber: 8,
      roll: 9,
      hit: true,
    },
  },
  review: {
    before: JUMP_STEP.after,
    after: KILL_STEP.after,
    number: 2,
    count: 3,
  },
};

const CHARGE: IDemoStep = {
  ...KILL_STEP,
  phase: GamePhase.PhysicalAttack,
  title: 'Alpha charges Ogre',
  before: JUMP_STEP.after,
  after: [
    demoUnit(JUMP_STEP.after[0].token, 20, 55),
    JUMP_STEP.after[1],
    demoUnit(OGRE, 20, 50),
  ],
  melee: {
    window: 'early',
    attack: 'charge',
    targetId: OGRE.unitId,
    damage: 10,
    selfDamage: 5,
  },
};

const region = () => screen.getByRole('region', { name: 'Current Action' });

describe('the guided battle narration', () => {
  it('identifies the acting side and moving unit in their map colours without changing the announcement', () => {
    const { steps } = createDemoScenario(1, guidedBattleCatalog());
    const clock = testClock(0);
    const view = render(<DemoNarration step={steps[0]} clock={clock} />);
    expect(screen.getByRole('heading')).toHaveAccessibleName(steps[0].title);
    expect(within(screen.getByRole('heading')).getByText('Allies')).toHaveClass(
      'text-tactical-allied',
    );
    view.rerender(<DemoNarration compact step={steps[1]} clock={clock} />);
    expect(screen.getByRole('heading')).toHaveAccessibleName(steps[1].title);
    expect(
      within(screen.getByRole('heading')).getByText('Bramble'),
    ).toHaveClass('text-tactical-opposing');
  });
  it.each([true, false])(
    'keeps the lesson behind Details and shows one result (compact=%s)',
    (compact) => {
      const { steps } = createDemoScenario(1, guidedBattleCatalog());
      const clock = testClock(0);
      const caption = (step: IDemoStep) => (
        <DemoNarration
          step={step}
          clock={clock}
          compact={compact}
          onDetails={jest.fn()}
        />
      );
      const view = render(caption(steps[0]));
      expect(region()).toHaveTextContent('Allies defer');
      expect(region()).not.toHaveTextContent(/move first|Initiative|High roll/);
      expect(
        screen.getByRole('button', { name: 'Action Details' }),
      ).toBeVisible();
      view.rerender(caption(steps[1]));
      expect(region()).toHaveTextContent('Bramble walks 3 hexes');
      expect(region()).not.toHaveTextContent(/Movement|Bramble moves first/);
      expect(region()).toHaveTextContent('+1 heat');
      expect(region().querySelector('[data-icon-name="flame"]')).not.toBeNull();
    },
  );

  it('puts the attacker and target around a sword and labels the move once, without a third line of losses', () => {
    const step = createDemoScenario(4, guidedBattleCatalog()).steps.find(
      (item) => item.melee?.attack === 'dfa',
    )!;
    const clock = testClock(0);
    render(<DemoNarration compact step={step} clock={clock} />);
    const heading = screen.getByRole('heading');
    const swords = heading.querySelector('[data-icon-name="swords"]');
    expect(swords).toBeInTheDocument();
    expect(swords).toHaveAttribute('width', '24');
    expect(swords?.querySelectorAll('[data-silver-blade]')).toHaveLength(2);
    expect(swords?.previousElementSibling).toHaveTextContent('Halyard');
    expect(swords?.nextElementSibling).toHaveTextContent('Sorrel');
    expect(screen.getByText('Death From Above')).toBeVisible();
    expect(heading).toHaveAccessibleName(/Halyard attacks Sorrel/);
    expect(region()).not.toHaveTextContent(/ uses |−11|−17/);
    clock.set(1);
    expect(swords?.previousElementSibling).toHaveTextContent(/Halyard\s*−11/);
    expect(swords?.nextElementSibling).toHaveTextContent(/Sorrel\s*−17/);
    expect(region().textContent?.match(/Halyard|Sorrel/g)).toEqual([
      'Halyard',
      'Sorrel',
    ]);
    clock.set(0);
    expect(region()).not.toHaveTextContent(/−11|−17/);
  });

  it('marks a shot review as a historical frame of a settled volley on both sides of impact', () => {
    const clock = testClock(0.2);
    render(<DemoNarration step={REVIEW} clock={clock} />);
    expect(region()).toHaveTextContent('Shot Review 2 of 3 · before impact');
    const heading = screen.getByRole('heading');
    expect(heading).toHaveAccessibleName(
      'Alpha Wolverine fires at Ogre Hunchback',
    );
    expect(heading.querySelector('[data-attack-pair]')).toBeInTheDocument();
    expect(heading).toHaveAttribute(
      'title',
      'Alpha Wolverine fires PPC at Ogre Hunchback',
    );
    expect(region()).toHaveTextContent('Needs 8+');
    expect(region()).not.toHaveTextContent(/Rolled 9|destroyed/);
    expect(region()).not.toHaveTextContent(REVIEW.title);
    expect(region()).toHaveTextContent('Volley already settled');
    clock.set(DEMO_IMPACT_PROGRESS);
    expect(region()).toHaveTextContent('Shot Review 2 of 3 · after impact');
    expect(heading).toHaveAttribute('title', REVIEW.title);
    expect(heading).toHaveAccessibleName(
      'Alpha Wolverine fires at Ogre Hunchback',
    );
    expect(region()).toHaveTextContent('CT destroyed');
    expect(region()).toHaveTextContent('Rolled 9 vs 8+');
    expect(region()).not.toHaveTextContent(REVIEW.description);
    expect(region()).toHaveTextContent('Volley already settled');
    clock.set(0.1);
    expect(region()).toHaveTextContent('before impact');
    expect(region()).not.toHaveTextContent(/Rolled 9|destroyed/);
    expect(heading).not.toHaveAttribute('title', REVIEW.title);
    expect(region()).not.toHaveTextContent(REVIEW.title);
  });

  it('keeps long explanations on demand and does not spoil a shot before impact', () => {
    const clock = testClock(0.2);
    const showDetails = jest.fn();
    render(
      <DemoNarration step={REVIEW} clock={clock} onDetails={showDetails} />,
    );
    expect(region()).toHaveTextContent('Needs 8+');
    expect(region()).not.toHaveTextContent(/destroyed|Rolled 9/);
    expect(region()).not.toHaveTextContent(REVIEW.description);
    clock.set(DEMO_IMPACT_PROGRESS);
    expect(region()).toHaveTextContent('CT destroyed');
    expect(screen.getByTitle('Center Torso')).toHaveTextContent('CT');
    expect(screen.getByRole('heading')).toHaveAccessibleName(
      'Alpha Wolverine fires at Ogre Hunchback',
    );
    expect(region()).toHaveTextContent('PPC');
    expect(region()).toHaveTextContent('Rolled 9 vs 8+');
    expect(region()).not.toHaveTextContent(REVIEW.description);
    screen.getByRole('button', { name: 'Action Details' }).click();
    expect(showDetails).toHaveBeenCalledTimes(1);
  });

  it('names every unit that loses armor in a charge only once the contact lands', () => {
    const clock = testClock(0.2);
    render(<DemoNarration step={CHARGE} clock={clock} />);
    const losses = () =>
      Array.from(region().querySelectorAll('[data-melee-loss]'), (badge) => [
        badge.closest('[data-combatant]')?.getAttribute('data-combatant'),
        badge.textContent?.trim(),
      ]);
    expect(losses()).toEqual([]);
    clock.set(DEMO_IMPACT_PROGRESS);
    expect(losses()).toEqual([
      ['alpha', '−5 armor self damage'],
      [OGRE.unitId, '−10 armor'],
    ]);
    clock.set(0.3);
    expect(losses()).toEqual([]);
  });
});
