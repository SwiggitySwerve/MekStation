import { render, screen } from '@testing-library/react';
import React from 'react';

import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  type IUnitToken,
} from '@/types/gameplay';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';

import { buildBoard3D } from '../../BattleView3D/battleView3d.model';
import { routeSignature } from '../../BattleView3D/routeGeometry';
import { traceColour, visibleMovementTraces } from '../movementTraceModel';
import { MovementTraces } from '../MovementTraces';
import { traceVertices } from './traceVertices.test-helpers';

const from = { q: 0, r: 1 },
  bend = { q: 1, r: 0 },
  to = { q: 2, r: 0 };
const tokens = [
  { unitId: 'one', side: GameSide.Player, isSelected: true },
  { unitId: 'two', side: GameSide.Opponent },
  { unitId: 'fog', side: GameSide.Opponent, fogStatus: 'lastKnown' },
] as IUnitToken[];
const state = {
  turn: 2,
  phase: GamePhase.Movement,
  sequencedTurns: true as const,
};
const move = (index: number, id: string, jump = false, turn = 2) =>
  createMovementDeclaredEvent(
    'game',
    index,
    turn,
    id,
    from,
    to,
    Facing.North,
    jump ? MovementType.Jump : MovementType.Walk,
    2,
    2,
    [from, bend, to],
  );
const events = [
  move(1, 'one', false, 1),
  move(2, 'one'),
  createMovementLockedEvent('game', 3, 2, 'one'),
  move(4, 'two', true),
  move(5, 'fog'),
  move(6, 'absent'),
];

it('keeps enemy routes distinct and repaints Orbit when a different enemy inherits Alpha', () => {
  const routes = (viewer: GameSide) =>
    visibleMovementTraces(state, events, tokens, viewer);
  const charlie = routes(GameSide.Third);
  const hotel = routes(GameSide.Eighth);
  expect(charlie.map(traceColour)).toEqual(['#a855f7', '#fecaca']);
  expect(hotel.map(traceColour)).toEqual(['#e2e8f0', '#fecaca']);
  expect(routeSignature(charlie)).not.toBe(routeSignature(hotel));
  expect(routes(GameSide.Opponent).map(traceColour)).toEqual([
    '#fecaca',
    '#67e8f9',
  ]);
});

it('retains visible origins and routes after individual locks, and clears them on leaving movement', () => {
  const traces = visibleMovementTraces(state, events, tokens, GameSide.Player);
  expect(traces.map((t) => t.id)).toEqual(['one', 'two']);
  expect(traces[0].path).toEqual([from, bend, to]);
  const { rerender } = render(
    <svg>
      <MovementTraces traces={traces} />
    </svg>,
  );
  const arrows = screen.getAllByTestId('movement-arrow');
  expect(arrows).toHaveLength(2);
  expect(arrows[0]).toHaveAttribute('data-from', '0,1');
  expect(arrows[0]).toHaveAttribute('data-to', '2,0');
  expect(arrows[0].querySelector('[data-arrow-tip]')).toBeTruthy();
  expect(arrows[1]).toHaveAttribute('data-side', 'enemy');
  expect(arrows[1].querySelector('[stroke-dasharray]')).toBeTruthy();
  for (const phase of [GamePhase.WeaponAttack, GamePhase.PhysicalAttack]) {
    rerender(
      <svg>
        <MovementTraces
          traces={visibleMovementTraces(
            { ...state, phase },
            events,
            tokens,
            GameSide.Player,
          )}
        />
      </svg>,
    );
    expect(screen.queryByTestId('movement-arrow')).toBeNull();
  }
  expect(
    visibleMovementTraces(
      { ...state, sequencedTurns: undefined },
      events,
      tokens,
      GameSide.Player,
    ),
  ).toEqual([]);
});
it('shows a draft without exposing sealed orders, suppresses stationary markers and deduplicates turns in place', () => {
  const draft = visibleMovementTraces(state, [], tokens, GameSide.Player, [
    from,
    from,
    bend,
    to,
    to,
  ]);
  expect(draft).toHaveLength(1);
  expect(draft[0]).toMatchObject({ draft: true, path: [from, bend, to] });
  expect(
    visibleMovementTraces(state, [], tokens, GameSide.Player, [from, from]),
  ).toHaveLength(0);
  expect(
    visibleMovementTraces(state, [move(1, 'one')], tokens, GameSide.Player, [
      from,
      to,
    ]),
  ).toHaveLength(1);
  expect(
    visibleMovementTraces(state, events, tokens, GameSide.Opponent).map(
      (t) => t.friendly,
    ),
  ).toEqual([false, true]);
});

it('carries the same visible arrows onto the raised ground in the 3D view', () => {
  const board = buildBoard3D(4, []);
  const trace = visibleMovementTraces(
    state,
    events,
    tokens,
    GameSide.Player,
  )[0];
  const hex = board.byKey.get('2,0')!;
  const raised = {
    ...board,
    byKey: new Map(board.byKey).set('2,0', { ...hex, topY: 2 }),
  };
  const vertices = traceVertices(raised, trace);
  expect(vertices.length).toBeGreaterThan(0);
  expect(vertices.length % 9).toBe(0);
  const levels = vertices.filter((_, n) => n % 3 === 1);
  expect(Math.min(...levels)).toBeGreaterThan(0);
  expect(Math.max(...levels)).toBeGreaterThan(2);
  expect(traceVertices(raised, { ...trace, path: [from] })).toEqual([]);
});
