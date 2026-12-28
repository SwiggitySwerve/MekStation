/**
 * The opened panel reads the same at every size: the goal once, the turn
 * instruction, why the control is off and one name round the record sheet.
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import { GamePhase } from '@/types/gameplay';

import { createDemoSession } from '../../__tests__/addInteractiveCombatCoreUI.smoke.test-helpers';
import { BattlePanelContent } from '../BattlePanelContent';

jest.mock('../BattleMenu', () => ({ BattleMenuPanel: () => null }));

type Props = React.ComponentProps<typeof BattlePanelContent>;

const REASON = 'The battle is paused.';

function open(panel: 'roster' | 'unit', compact: boolean) {
  const base = createDemoSession();
  const session = {
    ...base,
    currentState: {
      ...base.currentState,
      phase: GamePhase.Movement,
      sequencedTurns: true as const,
    },
  };
  const view = {
    compact,
    session,
    controls: { view3d: { active: false } },
    eventActorLookup: {},
    phaseAdvanceControl: { disabledReason: REASON },
  };
  const panels = {
    surface: { panel, standing: false, phone: false },
    closeButton: { current: null },
    scrollBody: { current: null },
    selected: null,
    allies: new Set<string>(),
    dismiss: jest.fn(),
  };
  const game = { view, inspectSheet: () => <p>Sheet</p> };
  render(
    <BattlePanelContent
      {...({ game, panels } as unknown as Props)}
      moving={false}
      passReason={null}
      roster={<p>Units</p>}
    />,
  );
  return within(screen.getByTestId('compact-panel'));
}

describe.each([
  ['compact', true],
  ['wide', false],
])('the opened panel on a %s screen', (_size, compact) => {
  it('gives the goal once, the turn instruction and why the control is off', () => {
    const panel = open('roster', compact);

    expect(panel.getAllByTestId('battle-goal-full')).toHaveLength(1);
    expect(panel.getByText(/Sides alternate moves/)).toBeVisible();
    expect(panel.getByText(REASON)).toBeVisible();
  });

  it('names the record sheet the same way', () => {
    const panel = open('unit', compact);

    expect(panel.getByTestId('record-sheet-panel')).toHaveTextContent('Sheet');
  });
});
