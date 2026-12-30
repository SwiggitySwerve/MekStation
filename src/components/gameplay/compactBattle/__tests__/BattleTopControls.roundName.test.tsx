/**
 * WCAG 2.5.3: the round button's name holds the words it shows. axe joins the
 * shown text nodes as written, so the number and the phase need a space, and a
 * narrow bar must not show a shortened word as text.
 */
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import React from 'react';

import { GamePhase, GameStatus } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../../GameplayLayout.render';

import { BattleTopControls } from '../BattleTopControls';

const view = {
  session: {
    config: { turnLimit: 0 },
    currentState: {
      turn: 2,
      phase: GamePhase.Movement,
      status: GameStatus.Active,
      units: {},
      turnEvents: [],
    },
  },
  phaseQueueProjection: {
    unresolvedUnits: [],
    initiativeOrder: [],
    blockers: [],
    activeUnitId: null,
  },
  layout: { eventLogCollapsed: true },
  controls: { view3d: { active: false }, locatedUnitIds: new Set() },
  isHiddenFromViewer: () => false,
  eventActorLookup: {},
  playerSide: 'player',
} as unknown as IGameplayLayoutViewProps;

const shown = () => {
  render(<BattleTopControls view={view} panel={null} show={jest.fn()} />);
  return screen.getByTestId('compact-status');
};

it('separates the shown round number from the shown phase', () => {
  const status = shown();
  expect(status.textContent).toBe('Round 2 Movement');
  expect(status).toHaveAccessibleName('Round 2 Movement, Turn Order');
});

it('shows a narrow bar the letter R as drawn content, not as text', () => {
  const status = shown();
  const css = readFileSync(
    path.join(__dirname, '..', 'TurnBar.module.css'),
    'utf8',
  );
  expect(css).toMatch(/\.roundNumber > span::before \{\s*content: 'R';/);
  // What the narrow rule leaves of the shown text.
  status
    .querySelectorAll('[data-testid="turn-number"] > span > span')
    .forEach((word) => word.remove());
  expect(status.textContent?.trim()).toBe('2 Movement');
});
