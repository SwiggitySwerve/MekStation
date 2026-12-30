import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { wideDemoViewport } from '@/components/gameplay/battleDemo/__tests__/wideDemoViewport';
import { createDemoScenario } from '@/components/gameplay/battleDemo/scenario';
import {
  DEMO_IMPACT_PROGRESS,
  DemoImpact,
} from '@/components/gameplay/battleDemo/types';
import GuidedBattlePage, { getStaticProps } from '@/pages/gameplay/demo';
import { useAnimationQueue } from '@/stores/useAnimationQueue';

function seek(fraction: number) {
  const slider = screen.getByRole('slider', { name: 'Step Progress' });
  fireEvent.change(slider, {
    target: { value: String(fraction * Number(slider.getAttribute('max'))) },
  });
}

describe('Guided Battle integration on a wide display', () => {
  wideDemoViewport();

  it('includes a live board in the scripted viewer and isolates playback across sizes', async () => {
    const { props } = await getStaticProps();
    const before = useAnimationQueue.getState();
    const view = render(<GuidedBattlePage {...props} />);
    await screen.findByTestId('demo-board');
    expect(
      screen.getByRole('heading', { name: 'Switchback Pass' }),
    ).toBeVisible();
    expect(screen.getByText(/Scripted battle/i)).toBeVisible();
    expect(
      screen.getByRole('link', { name: /back to gameplay/i }),
    ).toHaveAttribute('href', '/gameplay');
    const board = screen.getByTestId('demo-board');
    expect(within(board).getAllByTestId('tabletop-mech')).toHaveLength(2);
    expect(
      screen
        .getByRole('heading', { name: 'Switchback Pass' })
        .closest('header'),
    ).toHaveAttribute('data-map-fit-inset');
    for (const control of [
      screen.getByRole('region', { name: 'Current Action' }),
      screen.getByRole('group', { name: 'Demo Playback' }),
    ]) {
      expect(board).toContainElement(control);
      expect(control.closest('[data-map-fit-inset]')).not.toBeNull();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Next Step' }));
    seek(0.37);
    expect(within(board).getByTestId('demo-moving-unit')).toBeInTheDocument();
    const size = screen.getByRole('combobox', { name: 'Team size' });
    size.focus();
    fireEvent.change(size, {
      target: { value: '4' },
    });
    expect(size).toHaveFocus();
    expect(board).not.toBeInTheDocument();
    const larger = screen.getByTestId('demo-board');
    expect(within(larger).getAllByTestId('tabletop-mech')).toHaveLength(8);
    expect(larger).toHaveAttribute(
      'data-demo-step',
      createDemoScenario(4, props.catalog).steps[0].id,
    );
    expect(screen.getByRole('combobox', { name: 'Team size' })).toHaveValue(
      '4',
    );
    expect(screen.getByRole('slider', { name: 'Step Progress' })).toHaveValue(
      '0',
    );
    view.unmount();
    expect(useAnimationQueue.getState()).toBe(before);
  });

  it('scrubs movement and shooting locks and distinguishes a review from new fire', async () => {
    const { props } = await getStaticProps();
    render(<GuidedBattlePage {...props} />);
    const board = await screen.findByTestId('demo-board');
    const action = screen.getByRole('region', { name: 'Current Action' });
    const timeline = screen.getByRole('tabpanel', { name: 'Timeline' });
    const steps = createDemoScenario(1, props.catalog).steps;
    function go(test: (s: (typeof steps)[number]) => boolean) {
      const step = steps.find(test)!;
      fireEvent.click(
        timeline.querySelector(
          '[data-step-index="' + steps.indexOf(step) + '"]',
        )!,
      );
    }
    seek(0.97);
    expect(action).toHaveTextContent(steps[0].title);
    expect(action).not.toHaveTextContent('4 + 5');
    expect(
      within(action).getByRole('button', { name: 'Action Details' }),
    ).toBeVisible();
    go((s) => !!s.move && s.actorId === 'demo-lantern');
    seek(1);
    expect(within(board).getAllByTestId('movement-arrow')).toHaveLength(2);
    go((s) => s.lock === 'movement');
    seek(0.49);
    expect(within(board).getAllByTestId('movement-arrow')).toHaveLength(2);
    seek(0.51);
    expect(within(board).queryByTestId('movement-arrow')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Go to Early Melee' }));
    seek(1);
    const punch = within(action).getByRole('heading', {
      name: /Bramble attacks Lantern/,
    });
    expect(punch.querySelector('[data-icon-name="swords"]')).toBeVisible();
    expect(within(action).getByTitle(/Street Fighter/)).toHaveTextContent(
      'Punch',
    );
    expect(action).not.toHaveTextContent('Street Fighter');
    expect(within(board).getByTestId('demo-melee')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Go to Declare Shots' }),
    );
    seek(1);
    expect(board.querySelector('[data-demo-flight]')).toBeNull();
    expect(within(board).getByTestId('demo-target')).toBeInTheDocument();
    go((s) => s.turn === 2 && !!s.initiative);
    fireEvent.click(
      screen.getByRole('button', { name: 'Go to Lock Shooting' }),
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Units' }));
    const units = screen.getByRole('tabpanel', { name: 'Units' });
    seek(0.48);
    expect(units).not.toHaveTextContent('Destroyed');
    expect(action).not.toHaveTextContent(/Simultaneous Volley|3\/3 Hit/);
    seek(0.52);
    expect(units).toHaveTextContent('Destroyed');
    expect(
      within(action).getByRole('heading', { name: 'Simultaneous Volley' }),
    ).toBeVisible();
    expect(action).toHaveTextContent('3/3 Hit');
    fireEvent.click(screen.getByRole('button', { name: 'Go to Shot Review' }));
    seek(0.51);
    expect(action).toHaveTextContent('Shot Review');
    expect(units).toHaveTextContent('Shot Review');
    expect(action).toHaveTextContent('Volley already settled');
    expect(within(action).getByTitle(/return fire/)).toHaveTextContent(
      'LRM 10',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Go to Melee' }));
    expect(units).toHaveTextContent('Destroyed');
  });
  it('rewinds the real impact, narrated outcome and roster together without replacing a moving frame with an unrelated game', async () => {
    const { props } = await getStaticProps();
    const { container } = render(<GuidedBattlePage {...props} />);
    await screen.findByTestId('demo-board');
    const scenario = createDemoScenario(1, props.catalog);
    const step = scenario.steps.find(
      (s) => s.shot?.impact === DemoImpact.Engine,
    )!;
    const record = step.shot!.payload;
    const target = step.before.find((u) => u.token.unitId === record.targetId)!;
    fireEvent.change(screen.getByLabelText('Jump to Effect'), {
      target: { value: step.id },
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Units' }));
    const narration = screen.getByRole('region', { name: 'Current Action' });
    const board = screen.getByTestId('demo-board');
    const roster = screen.getByRole('tabpanel', { name: 'Units' });
    const unit = () =>
      roster.querySelector('[data-unit-id="' + target.token.unitId + '"]')!;
    function expectBeforeImpact() {
      expect(board).toHaveAttribute('data-demo-result', 'before');
      expect(unit()).not.toHaveTextContent('Destroyed');
      expect(narration).toHaveTextContent(step.shot!.weaponName);
      expect(narration).toHaveTextContent('Needs 8+');
      expect(narration).not.toHaveTextContent(/destroyed|Rolled/i);
      expect(within(narration).queryByTitle(/destroyed/i)).toBeNull();
    }
    seek(DEMO_IMPACT_PROGRESS - 0.01);
    expectBeforeImpact();
    seek(DEMO_IMPACT_PROGRESS);
    expect(board).toHaveAttribute('data-demo-result', 'after');
    expect(
      within(narration).getByRole('heading', {
        name: 'Lantern fires at Bramble',
      }),
    ).toHaveAttribute('title', 'Bramble destroyed');
    expect(narration).toHaveTextContent(`Rolled ${record.roll} vs 8+`);
    expect(narration).toHaveTextContent('CT destroyed');
    expect(within(narration).getByTitle('Center Torso')).toHaveTextContent(
      'CT',
    );
    expect(
      within(narration).getByTitle(
        /10 damage removes the last 8 points of center torso structure\. Center torso destroyed\. Bramble is out of the battle\. The blast is an illustration\./,
      ),
    ).toHaveTextContent('PPC');
    expect(narration).not.toHaveTextContent(/10 damage|illustration/);
    expect(unit()).toHaveTextContent('Destroyed');
    expect(
      container.querySelector('[data-demo-impact="engine"]'),
    ).toBeInTheDocument();
    seek(0.31);
    expectBeforeImpact();
    expect(container.querySelector('[data-demo-impact]')).toBeNull();
    expect(
      container.querySelector('[data-demo-flight="energy"]'),
    ).toBeInTheDocument();
  });
});
