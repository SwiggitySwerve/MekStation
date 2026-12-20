/**
 * Keyboard focus after choosing a settled volley shot in the Units panel: the
 * chosen button leaves the DOM when its review opens, so focus must move to
 * the narrated current action instead of falling back to the document body.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { wideDemoViewport } from '@/components/gameplay/battleDemo/__tests__/wideDemoViewport';
import { createDemoScenario } from '@/components/gameplay/battleDemo/scenario';
import GuidedBattlePage, { getStaticProps } from '@/pages/gameplay/demo';

function seek(fraction: number) {
  const slider = screen.getByRole('slider', { name: 'Step progress' });
  fireEvent.change(slider, {
    target: { value: String(fraction * Number(slider.getAttribute('max'))) },
  });
}

describe('Guided battle volley review focus', () => {
  wideDemoViewport();
  it('moves keyboard focus to the current action when a chosen volley shot opens its review', async () => {
    const user = userEvent.setup();
    const { props } = await getStaticProps();
    render(<GuidedBattlePage {...props} />);
    await screen.findByTestId('demo-board');
    const steps = createDemoScenario(1, props.catalog).steps;
    const timeline = screen.getByRole('tabpanel', { name: 'Timeline' });
    const turnTwo = steps.findIndex((s) => s.turn === 2 && !!s.initiative);
    fireEvent.click(
      timeline.querySelector('[data-step-index="' + turnTwo + '"]')!,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Go to Lock shooting' }),
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Units' }));
    seek(1);

    const units = screen.getByRole('tabpanel', { name: 'Units' });
    const volley = within(units).getByRole('region', {
      name: 'Volley results',
    });
    const shot = within(volley).getAllByRole('button')[0];
    shot.focus();
    await user.keyboard('{Enter}');

    expect(shot).not.toBeInTheDocument();
    const action = screen.getByRole('region', { name: 'Current action' });
    expect(action).toHaveTextContent('Shot review');
    expect(action).toHaveFocus();
    await user.tab();
    expect(document.body).not.toHaveFocus();
  });
});
