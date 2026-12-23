/**
 * Engine destruction in the default 1v1 duel, examined on a rotated tabletop:
 * seeking backwards and forwards across the impact boundary keeps the board
 * token, the Units inspector card and the narration on the same side of it.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { wideDemoViewport } from '@/components/gameplay/battleDemo/__tests__/wideDemoViewport';
import { createDemoScenario } from '@/components/gameplay/battleDemo/scenario';
import {
  DEMO_IMPACT_PROGRESS,
  DemoImpact,
} from '@/components/gameplay/battleDemo/types';
import GuidedBattlePage, { getStaticProps } from '@/pages/gameplay/demo';

import {
  installFrameDriver,
  type IFrameDriver,
} from './useDemoPlayback.harness';

function slider(): HTMLElement {
  return screen.getByRole('slider', { name: 'Step progress' });
}

/** Seek to an exact slider value, so each side of the boundary is unambiguous. */
function seekTo(value: number): void {
  fireEvent.change(slider(), { target: { value: String(value) } });
}

describe('Guided battle engine destruction seek on a rotated board', () => {
  wideDemoViewport();
  let frames: IFrameDriver;
  beforeEach(() => {
    frames = installFrameDriver();
  });
  afterEach(() => frames.restore());

  it('keeps token, inspector and narration consistent on both sides of the engine impact', async () => {
    const { props } = await getStaticProps();
    render(<GuidedBattlePage {...props} />);
    const board = await screen.findByTestId('demo-board');

    const steps = createDemoScenario(1, props.catalog).steps;
    const index = steps.findIndex((s) => s.shot?.impact === DemoImpact.Engine);
    expect(index).toBeGreaterThan(0);
    const step = steps[index];
    const shot = step.shot!;
    const targetId = shot.payload.targetId;
    const frame = step.review ?? step;
    const nameOf = (id: string) =>
      frame.before.find((u) => u.token.unitId === id)!.token.name;
    const target = nameOf(targetId);
    const attacker = nameOf(shot.payload.attackerId);
    // Destruction follows loss of the center torso, even with structure
    // remaining elsewhere on the unit.
    expect(shot.payload.location).toBe('center_torso');
    expect(
      frame.before.find((u) => u.token.unitId === targetId)!.token.isDestroyed,
    ).toBe(false);
    expect(
      frame.after.find((u) => u.token.unitId === targetId)!.token.isDestroyed,
    ).toBe(true);

    const timeline = screen.getByRole('tabpanel', { name: 'Timeline' });
    fireEvent.click(
      timeline.querySelector('[data-step-index="' + index + '"]')!,
    );
    expect(board).toHaveAttribute('data-demo-step', step.id);

    // Rotate the tabletop camera before examining the contact.
    const layer = screen.getByTestId('map-projection-layer');
    expect(layer).toHaveAttribute('data-projection-mode', 'tabletop');
    const startRotation = layer.getAttribute('data-isometric-rotation-step');
    fireEvent.click(screen.getByTestId('map-view-toggle'));
    fireEvent.click(screen.getByTestId('projection-rotate-right'));
    const rotation = layer.getAttribute('data-isometric-rotation-step');
    expect(rotation).not.toBe(startRotation);

    fireEvent.click(screen.getByRole('tab', { name: 'Units' }));
    const units = screen.getByRole('tabpanel', { name: 'Units' });
    const action = screen.getByRole('region', { name: 'Current action' });

    const max = Number(slider().getAttribute('max'));
    const boundary = DEMO_IMPACT_PROGRESS * max;
    const beforeImpact = Math.floor(boundary) - 1;
    const afterImpact = Math.ceil(boundary) + 1;

    const expectBefore = () => {
      expect(board).toHaveAttribute('data-demo-result', 'before');
      const token = within(layer).getByTestId('unit-token-' + targetId);
      expect(
        within(token).getByTestId('tabletop-mech-wedge'),
      ).toBeInTheDocument();
      const card = units.querySelector<HTMLElement>(
        '[data-unit-id="' + targetId + '"]',
      )!;
      expect(card).toHaveTextContent(target);
      expect(within(card).queryByText('Destroyed')).toBeNull();
      expect(card).not.toHaveTextContent(/center torso/i);
      expect(within(action).getByRole('heading', { level: 2 })).toHaveAttribute(
        'title',
        attacker + ' fires ' + shot.weaponName + ' at ' + target,
      );
      expect(action).not.toHaveTextContent(/destroyed|Rolled 10/);
      expect(within(action).queryByTitle(step.description)).toBeNull();
    };
    const expectAfter = () => {
      expect(board).toHaveAttribute('data-demo-result', 'after');
      const tokens = within(layer).getAllByTestId('unit-token-' + targetId);
      expect(tokens).toHaveLength(1);
      expect(
        within(tokens[0]).getByTestId('tabletop-mech'),
      ).toBeInTheDocument();
      expect(within(tokens[0]).queryByTestId('tabletop-mech-wedge')).toBeNull();
      const card = units.querySelector<HTMLElement>(
        '[data-unit-id="' + targetId + '"]',
      )!;
      expect(within(card).getByText('Destroyed')).toBeInTheDocument();
      expect(card).toHaveTextContent(/Destroyed · center torso/i);
      const heading = within(action).getByRole('heading', { level: 2 });
      expect(heading).toHaveAttribute('title', step.title);
      expect(heading).toHaveAccessibleName(attacker + ' fires at ' + target);
      expect(action).toHaveTextContent('CT destroyed');
      expect(within(action).getByTitle(step.description)).toHaveTextContent(
        'PPC',
      );
      expect(action).not.toHaveTextContent(step.description);
    };

    seekTo(afterImpact);
    expectAfter();
    const wreckHex = within(layer)
      .getByTestId('unit-token-' + targetId)
      .getAttribute('data-token-map-position');

    seekTo(beforeImpact);
    expectBefore();
    expect(
      within(layer)
        .getByTestId('unit-token-' + targetId)
        .getAttribute('data-token-map-position'),
    ).toBe(wreckHex);

    seekTo(afterImpact);
    expectAfter();

    // Seeking never resets the camera or leaves the engine step.
    expect(layer).toHaveAttribute('data-isometric-rotation-step', rotation!);
    expect(board).toHaveAttribute('data-demo-step', step.id);
  });
});
