/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { generateHexesInRadius } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { MovementType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IDemoStep } from '../types';

import { DemoBoard } from '../DemoBoard';
import { DEMO_MOVE_START } from '../demoBoardModel';
import { DEMO_MOVE_DONE } from '../types';
import {
  JUMP_STEP,
  KILL_STEP,
  MOVE_STEP,
  SCENARIO,
  testClock,
  WALK_PATH,
  type ITestClock,
} from './demoBoard.fixture';

const MID = (DEMO_MOVE_START + DEMO_MOVE_DONE) / 2;
const lookup = new Map(
  SCENARIO.terrain.map((t) => [coordToKey(t.coordinate), t]),
);
const tabletop = createTabletopProjection(
  generateHexesInRadius(SCENARIO.radius),
  lookup,
  0,
);

function mount(
  step: IDemoStep,
  progress: number,
  {
    reducedMotion = false,
    selectedId = null,
  }: { reducedMotion?: boolean; selectedId?: string | null } = {},
): { clock: ITestClock; onSelect: jest.Mock; layer: HTMLElement } {
  const clock = testClock(progress);
  const onSelect = jest.fn();
  render(
    <div style={{ height: 480 }}>
      <DemoBoard
        scenario={SCENARIO}
        step={step}
        clock={clock}
        reducedMotion={reducedMotion}
        selectedId={selectedId}
        onSelect={onSelect}
      >
        <g data-testid="captain-fx" />
      </DemoBoard>
    </div>,
  );
  return { clock, onSelect, layer: screen.getByTestId('map-projection-layer') };
}

function numberAttr(element: Element, name: string): number {
  return Number(element.getAttribute(name));
}

function tokenPosition(unitId: string): string | null {
  const [token] = screen.getAllByTestId(`unit-token-${unitId}`);
  return token.getAttribute('data-token-map-position');
}

describe('DemoBoard', () => {
  it('draws the scripted terrain as raised tabletop tiles with one miniature and label per unit', () => {
    const { layer } = mount(MOVE_STEP, 1);
    const board = screen.getByTestId('demo-board');
    expect(board).toHaveClass('h-full', 'w-full');
    expect(screen.getByTestId('hex-map-container')).toHaveClass(
      'h-full',
      'w-full',
    );
    expect(layer).toHaveAttribute('data-projection-mode', 'tabletop');
    expect(
      within(layer).getAllByTestId(/^tabletop-tile--?\d+--?\d+$/),
    ).toHaveLength(37);
    for (const id of ['alpha', 'bravo', 'ogre']) {
      expect(within(layer).getAllByTestId(`unit-token-${id}`)).toHaveLength(1);
    }
    expect(within(layer).getAllByTestId('tabletop-mech')).toHaveLength(3);
    expect(within(layer).getAllByTestId('tabletop-label')).toHaveLength(3);
    // The ridge hex is raised: its miniature stands on the lifted centre.
    const ridge = tabletop.center({ q: 0, r: 0 });
    expect(screen.getByTestId('unit-token-alpha')).toHaveAttribute(
      'transform',
      `translate(${ridge.x}, ${ridge.y}) scale(1)`,
    );
  });

  it('flags the active actor, selects a clicked unit and clears on a background hex', () => {
    const { onSelect } = mount(MOVE_STEP, 1, { selectedId: 'ogre' });
    expect(screen.getByTestId('unit-token-alpha')).toHaveAttribute(
      'aria-label',
      expect.stringContaining('active unit'),
    );
    expect(screen.getByTestId('unit-token-bravo')).not.toHaveAttribute(
      'aria-label',
      expect.stringContaining('active unit'),
    );
    fireEvent.click(screen.getByTestId('unit-token-bravo'));
    expect(onSelect).toHaveBeenLastCalledWith('bravo');
    // An empty raised hex: the alpha left it on the ridge walk.
    const cell = screen.getByTestId('hex--1-0');
    fireEvent.click(
      within(cell).getByTestId('tabletop-tile-walls').querySelector('path')!,
    );
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('moves one miniature along the path on raised hexes and never leaves a stationary copy', () => {
    const { clock, layer } = mount(MOVE_STEP, 0);
    const start = tabletop.center(WALK_PATH[0]);
    let moving = screen.getByTestId('demo-moving-unit');
    expect(within(layer).getAllByTestId('unit-token-alpha')).toHaveLength(1);
    expect(within(moving).getByTestId('unit-token-alpha')).toBeInTheDocument();
    expect(numberAttr(moving, 'data-demo-move-x')).toBeCloseTo(start.x);
    expect(numberAttr(moving, 'data-demo-move-y')).toBeCloseTo(start.y);
    // Names and heading: the stationary label layer skips the moving unit,
    // which carries the existing moving-heading marker instead.
    expect(within(layer).getAllByTestId('tabletop-label')).toHaveLength(2);
    expect(
      within(layer).getByTestId('tabletop-moving-heading-alpha'),
    ).toBeInTheDocument();
    // The pending route is drawn once, as the ground arrow; the hexes carry
    // no second path highlight or step badges under it.
    expect(screen.getAllByTestId('movement-arrow')).toHaveLength(1);
    for (const hex of WALK_PATH) {
      expect(screen.getByTestId(`hex-${hex.q}-${hex.r}`)).not.toHaveAttribute(
        'data-path-index',
      );
    }
    expect(layer.querySelector('[data-path-step]')).toBeNull();

    clock.set(DEMO_MOVE_START);
    moving = screen.getByTestId('demo-moving-unit');
    expect(numberAttr(moving, 'data-demo-move-x')).toBeCloseTo(start.x);

    clock.set(MID);
    moving = screen.getByTestId('demo-moving-unit');
    const middle = tabletop.center(WALK_PATH[1]);
    expect(numberAttr(moving, 'data-demo-move-x')).toBeCloseTo(middle.x);
    expect(numberAttr(moving, 'data-demo-move-y')).toBeCloseTo(middle.y);
    expect(moving).toHaveAttribute('data-demo-anchor', '-1,0');
    const anchor = tabletop.center(WALK_PATH[1]);
    expect(within(moving).getByTestId('unit-token-alpha')).toHaveAttribute(
      'transform',
      `translate(${anchor.x}, ${anchor.y}) scale(1)`,
    );
    expect(within(layer).getAllByTestId('unit-token-alpha')).toHaveLength(1);
  });

  it('shows the after state from the result progress and the before state again when scrubbed back', () => {
    const { clock, layer } = mount(MOVE_STEP, 0.5);
    clock.set(DEMO_MOVE_DONE);
    expect(screen.queryByTestId('demo-moving-unit')).toBeNull();
    expect(screen.getByTestId('movement-arrow')).toBeInTheDocument();
    expect(within(layer).getAllByTestId('unit-token-alpha')).toHaveLength(1);
    expect(tokenPosition('alpha')).toBe('0,0');
    expect(within(layer).getAllByTestId('tabletop-label')).toHaveLength(3);
    expect(screen.getByTestId('demo-board')).toHaveAttribute(
      'data-demo-result',
      'after',
    );

    clock.set(0.3);
    expect(screen.getByTestId('demo-moving-unit')).toBeInTheDocument();
    expect(within(layer).getAllByTestId('unit-token-alpha')).toHaveLength(1);
    // A loop restarts the cue from its first pose.
    clock.set(0);
    const start = tabletop.center(WALK_PATH[0]);
    expect(
      numberAttr(screen.getByTestId('demo-moving-unit'), 'data-demo-move-x'),
    ).toBeCloseTo(start.x);
  });

  it('keeps static endpoints under reduced motion', () => {
    const { clock, layer } = mount(MOVE_STEP, MID, { reducedMotion: true });
    expect(screen.queryByTestId('demo-moving-unit')).toBeNull();
    expect(within(layer).getAllByTestId('unit-token-alpha')).toHaveLength(1);
    expect(tokenPosition('alpha')).toBe('-2,0');
    clock.set(0.9);
    expect(tokenPosition('alpha')).toBe('0,0');
  });

  it('holds the pending route still when the lesson asks for reduced motion', () => {
    mount(MOVE_STEP, MID, { reducedMotion: true });
    const arrow = screen.getByTestId('movement-arrow');
    expect(arrow).toHaveAttribute('data-state', 'pending');
    expect(arrow).toHaveAttribute('data-motion', 'static');
    expect(arrow.querySelector('[data-flow]')).toBeNull();
    expect(arrow.querySelector('animate')).toBeNull();
  });

  it('lets the pending route flow when the lesson plays in full motion', () => {
    mount(MOVE_STEP, MID, { reducedMotion: false });
    expect(screen.getByTestId('movement-arrow')).toHaveAttribute(
      'data-motion',
      'flow',
    );
  });

  it('keeps pending against locked and walk against jump readable while scrubbing', () => {
    const { clock } = mount(JUMP_STEP, MID, { reducedMotion: true });
    const arrow = (id: string) =>
      screen
        .getAllByTestId('movement-arrow')
        .find((a) => a.getAttribute('data-unit-id') === id)!;
    const read = (id: string) => [
      arrow(id).getAttribute('data-state'),
      arrow(id).getAttribute('data-mode'),
      arrow(id)
        .querySelector('[data-end-marker]')
        ?.getAttribute('data-end-marker'),
    ];
    expect(read('alpha')).toEqual(['locked', 'walk', 'solid']);
    expect(read('bravo')).toEqual(['pending', 'jump', 'open']);
    clock.set(DEMO_MOVE_DONE);
    expect(read('bravo')).toEqual(['locked', 'jump', 'solid']);
    clock.set(0.2);
    expect(read('bravo')).toEqual(['pending', 'jump', 'open']);
    expect(read('alpha')).toEqual(['locked', 'walk', 'solid']);
  });

  it('tells a walk from a run by its gait marks without motion', () => {
    const ogre = MOVE_STEP.before[2];
    const runStep: IDemoStep = {
      ...MOVE_STEP,
      id: 'ogre-runs',
      actorId: 'ogre',
      move: {
        mode: MovementType.Run,
        path: [ogre.token.position, { q: 1, r: -1 }, { q: 0, r: -1 }],
      },
      before: MOVE_STEP.after,
      after: MOVE_STEP.after,
    };
    const scenario = { ...SCENARIO, steps: [MOVE_STEP, runStep] };
    render(
      <DemoBoard
        scenario={scenario}
        step={runStep}
        clock={testClock(MID)}
        reducedMotion
        selectedId={null}
        onSelect={jest.fn()}
      />,
    );
    const [walk, run] = ['alpha', 'ogre'].map(
      (id) =>
        screen
          .getAllByTestId('movement-arrow')
          .find((a) => a.getAttribute('data-unit-id') === id)!,
    );
    expect(walk).toHaveAttribute('data-mode', 'walk');
    expect(run).toHaveAttribute('data-mode', 'run');
    const chevronsPerMark = (arrow: Element) =>
      arrow
        .querySelector('[data-gait-mark]')!
        .querySelectorAll('[data-chevron]').length;
    expect(chevronsPerMark(walk)).toBe(1);
    expect(chevronsPerMark(run)).toBe(2);
    expect(run).toHaveAttribute('data-motion', 'static');
  });

  it('lifts a jump along its arc and draws the existing jump trail', () => {
    mount(JUMP_STEP, MID);
    const moving = screen.getByTestId('demo-moving-unit');
    const from = tabletop.center(JUMP_STEP.move!.path[0]);
    const to = tabletop.center(JUMP_STEP.move!.path[1]);
    expect(numberAttr(moving, 'data-demo-move-x')).toBeCloseTo(
      (from.x + to.x) / 2,
    );
    expect(numberAttr(moving, 'data-demo-move-y')).toBeLessThan(
      (from.y + to.y) / 2 - 20,
    );
    expect(screen.getByTestId('jump-arc-bravo')).toBeInTheDocument();
  });

  it('keeps a destroyed unit as a wreck', () => {
    const { layer } = mount(KILL_STEP, 1);
    const wreck = within(layer).getByTestId('unit-token-ogre');
    expect(wreck).not.toHaveAttribute(
      'aria-label',
      expect.stringContaining('active unit'),
    );
    expect(within(wreck).getByTestId('tabletop-mech')).toBeInTheDocument();
    expect(within(wreck).queryByTestId('tabletop-mech-wedge')).toBeNull();
  });

  it('keeps unit positions and a single token per unit in every projection', () => {
    const { layer } = mount(MOVE_STEP, MID);
    expect(screen.queryByTestId('overlay-toggles')).toBeNull();
    expect(screen.queryByTestId('map-layers-toggle')).toBeNull();
    expect(screen.queryByTestId('projection-toggle')).toBeNull();
    fireEvent.click(screen.getByTestId('map-view-toggle'));
    fireEvent.click(screen.getByTestId('projection-toggle'));
    expect(layer).toHaveAttribute('data-projection-mode', 'topDown');
    const flat = hexToPixel(WALK_PATH[1]);
    const moving = screen.getByTestId('demo-moving-unit');
    expect(numberAttr(moving, 'data-demo-move-x')).toBeCloseTo(flat.x);
    expect(numberAttr(moving, 'data-demo-move-y')).toBeCloseTo(flat.y);
    expect(within(layer).getAllByTestId('unit-token-alpha')).toHaveLength(1);
    expect(tokenPosition('ogre')).toBe('2,-1');
    fireEvent.click(screen.getByTestId('projection-toggle'));
    expect(layer).toHaveAttribute('data-projection-mode', 'isometric2d');
    expect(within(layer).getAllByTestId('unit-token-alpha')).toHaveLength(1);
    expect(within(layer).getAllByTestId('unit-token-bravo')).toHaveLength(1);
  });

  it('keeps the unit names readable above effects that land on the miniatures', () => {
    const { layer } = mount(MOVE_STEP, MID);
    const fx = within(layer).getByTestId('captain-fx');
    for (const id of ['alpha', 'bravo', 'ogre']) {
      expect(
        screen.getByTestId(`unit-token-${id}`).compareDocumentPosition(fx) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    expect(
      fx.compareDocumentPosition(screen.getByTestId('tabletop-labels')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('never writes to the shared animation queue', () => {
    const changes = jest.fn();
    const unsubscribe = useAnimationQueue.subscribe(changes);
    const { clock } = mount(JUMP_STEP, 0);
    for (const p of [0.1, 0.3, 0.6, 0.8, 0.2, 1, 0]) clock.set(p);
    unsubscribe();
    expect(changes).not.toHaveBeenCalled();
    expect(useAnimationQueue.getState().active).toHaveLength(0);
  });
});
