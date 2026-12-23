/** The board renders once per result, not once per frame.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import { DemoBoard } from '../DemoBoard';
import { DEMO_MOVE_DONE } from '../types';
import { MOVE_STEP, SCENARIO, testClock } from './demoBoard.fixture';

const mockBoardRenders = { count: 0 };

jest.mock('@/components/gameplay/HexMapDisplay', () => {
  const ReactActual = jest.requireActual<typeof React>('react');
  const actual = jest.requireActual('@/components/gameplay/HexMapDisplay');
  function CountedHexMapDisplay(props: Record<string, unknown>) {
    mockBoardRenders.count += 1;
    return ReactActual.createElement(actual.HexMapDisplay, props);
  }
  return { ...actual, HexMapDisplay: CountedHexMapDisplay };
});

describe('DemoBoard render cost', () => {
  it('paints movement frames in the moving layer only and re-renders the board once at the result', () => {
    const clock = testClock(0.2);
    render(
      <DemoBoard
        scenario={SCENARIO}
        step={MOVE_STEP}
        clock={clock}
        reducedMotion={false}
        selectedId={null}
        onSelect={jest.fn()}
      />,
    );
    const initial = mockBoardRenders.count;
    const xs = new Set<string | null>();
    for (const p of [0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75]) {
      clock.set(p);
      xs.add(
        screen.getByTestId('demo-moving-unit').getAttribute('data-demo-move-x'),
      );
    }
    expect(xs.size).toBeGreaterThan(4);
    expect(mockBoardRenders.count).toBe(initial);
    clock.set(DEMO_MOVE_DONE);
    clock.set(0.9);
    clock.set(1);
    expect(mockBoardRenders.count).toBe(initial + 1);
  });
});
