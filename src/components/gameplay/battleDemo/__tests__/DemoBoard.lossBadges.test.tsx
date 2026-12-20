/**
 * Melee loss badges sit in the map foreground and place themselves around
 * the name plates the map drew; every other demo effect keeps its layer
 * beneath the plates.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import { GamePhase } from '@/types/gameplay';

import type { IDemoLossFrame } from '../demoContactLayout';

import { DemoBoard } from '../DemoBoard';
import { DEMO_IMPACT_PROGRESS, type IDemoStep } from '../types';
import { KILL_STEP, OGRE, SCENARIO, testClock } from './demoBoard.fixture';

const mockFrames: IDemoLossFrame[] = [];
jest.mock('../demoContactLayout', () => {
  const actual = jest.requireActual<typeof import('../demoContactLayout')>(
    '../demoContactLayout',
  );
  return {
    ...actual,
    demoLossBadges: (...args: Parameters<typeof actual.demoLossBadges>) => {
      mockFrames.push(args[2]);
      return actual.demoLossBadges(...args);
    },
  };
});

const DFA: IDemoStep = {
  ...KILL_STEP,
  phase: GamePhase.PhysicalAttack,
  after: KILL_STEP.before,
  melee: {
    window: 'early',
    attack: 'dfa',
    targetId: OGRE.unitId,
    damage: 10,
    selfDamage: 4,
  },
};

const FOLLOWS = Node.DOCUMENT_POSITION_FOLLOWING;

describe('DemoBoard melee loss badges', () => {
  beforeEach(() => mockFrames.splice(0));

  it('draws the badges above the name plates from the plates the map published', () => {
    render(
      <div style={{ height: 480 }}>
        <DemoBoard
          scenario={{ ...SCENARIO, steps: [...SCENARIO.steps, DFA] }}
          step={DFA}
          clock={testClock(DEMO_IMPACT_PROGRESS)}
          reducedMotion={false}
          selectedId={null}
          onSelect={() => {}}
        >
          <g data-testid="captain-fx" />
        </DemoBoard>
      </div>,
    );
    const labels = screen.getByTestId('tabletop-labels');
    const badges = Array.from(document.querySelectorAll('[data-demo-loss]'));
    expect(badges.map((b) => b.getAttribute('data-unit-id'))).toEqual([
      OGRE.unitId,
      'alpha',
    ]);
    for (const badge of badges)
      expect(labels.compareDocumentPosition(badge) & FOLLOWS).toBe(FOLLOWS);
    // The other effects stay beneath the plates.
    expect(
      screen.getByTestId('captain-fx').compareDocumentPosition(labels) &
        FOLLOWS,
    ).toBe(FOLLOWS);
    const last = mockFrames.at(-1)!;
    // Three models, three plates: the layout sees what the map drew.
    expect(last.drawn?.length).toBeGreaterThanOrEqual(6);
  });

  it('draws no badge before contact', () => {
    render(
      <div style={{ height: 480 }}>
        <DemoBoard
          scenario={SCENARIO}
          step={DFA}
          clock={testClock(0.2)}
          reducedMotion={false}
          selectedId={null}
          onSelect={() => {}}
        />
      </div>,
    );
    expect(document.querySelector('[data-demo-loss]')).toBeNull();
  });
});
